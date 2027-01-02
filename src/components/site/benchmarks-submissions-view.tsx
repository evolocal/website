"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import {
  BenchmarksSubmissionsControls,
  BenchmarksSubmissionsList,
  buildEffectiveSubmissionMeta,
  buildFallbackSubmissionRows,
  CANONICAL_SUBMISSION_SUITES,
  DEFAULT_SUBMISSIONS_STATE,
  mapServerSubmissionRows,
  parseSubmissionsState,
  serializeSubmissionsState,
  type SubmissionsQueryState,
} from "@/components/site/benchmarks-submissions-list";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import {
  resolveCommunityErrorMessage,
  useBenchmarkData,
} from "@/components/site/use-benchmark-data";
import {
  ListEmptyState,
  ListErrorStrip,
  OfflineNotice,
} from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import {
  clearListReturnSnapshot,
  readListReturnSnapshot,
  restoreScrollInstant,
  saveListReturnSnapshot,
  scrollToListTop,
} from "@/lib/list-return-state";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import type { BenchmarkRow } from "@/modules/community/benchmark-rows";
import { SMOKE_SUITE } from "@/modules/community/benchmark-tracks";
import { submissionRowToUnified } from "@/modules/community/benchmark-unified";
import { fetchPublicSubmissionsPaged } from "@/modules/community/client-paging-api";
import type { PublicBenchmarkSubmission } from "@/modules/community/contracts";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { clampPage, totalPages } from "@/modules/content/filters";

const RETURN_KEY = "benchmarks-submissions";
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface PagedFetchState {
  items: PublicBenchmarkSubmission[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  hasFetched: boolean;
  error: string | null;
}

type HistoryMode = "skip" | "replace" | "push";

const INITIAL_PAGED_STATE: PagedFetchState = {
  items: [],
  total: 0,
  page: 1,
  pageSize: DEFAULT_LIST_PAGE_SIZE,
  loading: false,
  hasFetched: false,
  error: null,
};

export function BenchmarksSubmissionsView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.submissionsPage;
  const benchmarksT = getBenchmarksMessages(locale);
  const configured = isSupabaseBrowserConfigured();

  const [state, setState] = useState<SubmissionsQueryState>(DEFAULT_SUBMISSIONS_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [paged, setPaged] = useState<PagedFetchState>(INITIAL_PAGED_STATE);
  const [retryTick, setRetryTick] = useState(0);

  const historyModeRef = useRef<HistoryMode>("skip");
  const lastSerializedRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const skipFetchKeyRef = useRef<string | null>(null);
  const listTopRef = useRef<HTMLDivElement>(null);
  const restoredScrollRef = useRef(false);

  const deferredQuery = useDeferredValue(state.query);

  const handleQueryString = useCallback(
    (qs: string) => {
      const normalized = qs.replace(/^\?/, "");
      if (lastSerializedRef.current === normalized && hydrated) return;
      const parsed = parseSubmissionsState(normalized);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeSubmissionsState(parsed);
      setState(parsed);
      setHydrated(true);
    },
    [hydrated],
  );

  useEffect(() => {
    const onPopState = () => {
      const qs = window.location.search.replace(/^\?/, "");
      const parsed = parseSubmissionsState(qs);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeSubmissionsState(parsed);
      setState(parsed);
      setHydrated(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const mode = historyModeRef.current;
    const qs = serializeSubmissionsState(state);
    lastSerializedRef.current = qs;
    if (mode === "skip") return;
    historyModeRef.current = "skip";
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl === currentUrl) return;
    if (mode === "push") {
      window.history.pushState(null, "", nextUrl);
    } else {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [hydrated, state]);

  const updateState = useCallback(
    (patch: Partial<SubmissionsQueryState>, mode: "push" | "replace") => {
      skipFetchKeyRef.current = null;
      historyModeRef.current = mode;
      setState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const resetFilters = useCallback(() => {
    skipFetchKeyRef.current = null;
    historyModeRef.current = "replace";
    setState((prev) => ({ ...DEFAULT_SUBMISSIONS_STATE, pageSize: prev.pageSize }));
  }, []);

  const catalogData = useBenchmarkData(officialBenchmarks, artifactMeta, {
    initialCatalogSha256: officialCatalogSha256,
    initialSecurityPolicy,
    loadCommunity: false,
  });

  const activePolicy = catalogData.securityPolicy ?? initialSecurityPolicy ?? null;
  const meta = useMemo(
    () => buildEffectiveSubmissionMeta(catalogData.artifactMeta, catalogData.official),
    [catalogData.artifactMeta, catalogData.official],
  );

  useEffect(() => {
    if (!configured || !hydrated) return;
    const fetchSig = JSON.stringify([
      state.suite,
      deferredQuery.trim(),
      state.includeSmoke,
      state.page,
      state.pageSize,
      state.before,
      retryTick,
    ]);
    if (skipFetchKeyRef.current === fetchSig) {
      skipFetchKeyRef.current = null;
      return;
    }

    const controller = new AbortController();
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setPaged((prev) => ({ ...prev, loading: true, error: null }));

    void fetchPublicSubmissionsPaged({
      page: state.page,
      pageSize: state.pageSize,
      suite: state.suite === "all" ? undefined : state.suite,
      excludeSmoke: !state.includeSmoke,
      q: deferredQuery.trim() || undefined,
      before: state.before,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return;
        setPaged({
          items: res.items,
          total: res.total,
          page: res.page,
          pageSize: res.pageSize,
          loading: false,
          hasFetched: true,
          error: null,
        });
        const nextBefore = state.before ?? res.snapshotBefore;
        const needsSync =
          res.page !== state.page || (nextBefore !== state.before && nextBefore !== null);
        if (needsSync) {
          skipFetchKeyRef.current = JSON.stringify([
            state.suite,
            deferredQuery.trim(),
            state.includeSmoke,
            res.page,
            state.pageSize,
            nextBefore,
            retryTick,
          ]);
          historyModeRef.current = "replace";
          setState((prev) => ({
            ...prev,
            page: res.page,
            before: prev.before ?? res.snapshotBefore,
          }));
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return;
        const msg = err instanceof Error && err.message.trim() ? err.message.trim() : "";
        setPaged((prev) => ({
          ...prev,
          loading: false,
          hasFetched: true,
          error: msg || benchmarksT.community.loadErrorFallback,
        }));
      });

    return () => {
      controller.abort();
    };
  }, [
    configured,
    hydrated,
    state.suite,
    deferredQuery,
    state.includeSmoke,
    state.page,
    state.pageSize,
    state.before,
    retryTick,
    benchmarksT.community.loadErrorFallback,
  ]);

  const useMockFallback =
    !paged.hasFetched &&
    !paged.loading &&
    (catalogData.status === "error" ||
      (catalogData.status === "ready" && catalogData.community.submissions.length > 0));

  const fallbackRowsData = useMemo<{ rows: BenchmarkRow[]; total: number }>(() => {
    if (!useMockFallback || catalogData.status !== "ready") {
      return { rows: [], total: 0 };
    }
    return buildFallbackSubmissionRows({
      official: catalogData.official,
      submissions: catalogData.community.submissions,
      meta,
      activePolicy,
      state,
      deferredQuery,
    });
  }, [
    useMockFallback,
    catalogData.status,
    catalogData.official,
    catalogData.community.submissions,
    meta,
    activePolicy,
    state,
    deferredQuery,
  ]);

  const serverRows = useMemo(
    () =>
      mapServerSubmissionRows({
        official: catalogData.official,
        items: paged.items,
        meta,
        activePolicy,
      }),
    [catalogData.official, paged.items, meta, activePolicy],
  );

  const rows = useMockFallback ? fallbackRowsData.rows : serverRows;
  const compare = useBenchmarkCompare();
  const activeUnifiedRow = useMemo(() => {
    if (!state.runKey) return null;
    const matched = rows.find((item) => item.key === state.runKey);
    return matched ? submissionRowToUnified(matched) : null;
  }, [rows, state.runKey]);
  const total = useMockFallback ? fallbackRowsData.total : paged.total;
  const resolvedPage = useMockFallback ? clampPage(state.page, total, state.pageSize) : paged.page;
  const ready = useMockFallback ? catalogData.status === "ready" : paged.hasFetched;
  const busy = !useMockFallback && paged.loading;
  const activeError = useMockFallback
    ? catalogData.status === "error"
      ? resolveCommunityErrorMessage(catalogData.error, benchmarksT.community.loadErrorFallback)
      : null
    : paged.error;

  const suiteOptions = useMemo(() => {
    const set = new Set<string>(CANONICAL_SUBMISSION_SUITES);
    if (state.includeSmoke) set.add(SMOKE_SUITE);
    if (state.suite !== "all") set.add(state.suite);
    for (const row of rows) {
      if (row.suite) set.add(row.suite);
    }
    return [...set];
  }, [state.includeSmoke, state.suite, rows]);

  const hasFilters = state.suite !== "all" || state.query.trim() !== "" || state.includeSmoke;

  const saveScrollSnapshot = useCallback((openedItemKey?: string) => {
    if (typeof window === "undefined") return;
    saveListReturnSnapshot(RETURN_KEY, { scrollY: window.scrollY, openedItemKey });
  }, []);

  useEffect(() => {
    const onPageHide = () => saveScrollSnapshot();
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [saveScrollSnapshot]);

  useIsomorphicLayoutEffect(() => {
    if (!ready || restoredScrollRef.current || rows.length === 0) return;
    const snap = readListReturnSnapshot(RETURN_KEY);
    if (!snap) return;
    restoredScrollRef.current = true;
    const selector = snap.openedItemKey
      ? `[data-submission-row="${CSS.escape(snap.openedItemKey)}"]`
      : undefined;
    restoreScrollInstant({ scrollY: snap.scrollY, itemSelector: selector });
    clearListReturnSnapshot(RETURN_KEY);
  }, [ready, rows.length]);

  const handleRetry = useCallback(() => {
    if (useMockFallback) {
      catalogData.retry?.();
      return;
    }
    skipFetchKeyRef.current = null;
    setRetryTick((n) => n + 1);
  }, [useMockFallback, catalogData]);

  const handlePageChange = (nextPage: number) => {
    updateState({ page: nextPage }, "push");
    scrollToListTop(listTopRef.current);
  };

  const handlePageSizeChange = (nextSize: number) => {
    updateState({ pageSize: nextSize, page: 1, before: null }, "replace");
    scrollToListTop(listTopRef.current);
  };

  const pageCount = totalPages(total, state.pageSize);
  const isUnconfigured = !configured && !useMockFallback;

  return (
    <BenchmarksShell
      active="submissions"
      locale={locale}
      counts={{
        official: catalogData.official.length,
        community: total,
        syncing: busy,
      }}
    >
      <SearchParamsSync onChange={handleQueryString} />

      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink">{t.heading}</h2>
          <p className="mt-1 text-sm text-ink-2">{t.subtitle}</p>
        </div>

        <OfflineNotice locale={locale} />

        <BenchmarksSubmissionsControls
          state={state}
          suiteOptions={suiteOptions}
          onUpdate={(patch) => updateState(patch, "replace")}
          locale={locale}
        />

        <div ref={listTopRef} />

        {isUnconfigured ? (
          <div className="border-y border-rule py-8 text-sm text-ink-2">{t.unconfigured}</div>
        ) : activeError && rows.length === 0 ? (
          <div data-community-load-error="true">
            <ListErrorStrip message={activeError} onRetry={handleRetry} locale={locale} />
          </div>
        ) : !ready && rows.length === 0 ? (
          <div className="border-y border-rule py-8 font-mono text-xs text-ink-3">{t.loading}</div>
        ) : rows.length === 0 ? (
          <ListEmptyState
            kind={hasFilters ? "no-match" : "empty"}
            message={hasFilters ? t.empty : t.emptyNoRuns}
            onReset={hasFilters ? resetFilters : undefined}
            resetLabel={hub.controls.resetAll}
            locale={locale}
          />
        ) : (
          <>
            {activeError && (
              <div data-community-load-error="true">
                <ListErrorStrip message={activeError} onRetry={handleRetry} locale={locale} />
              </div>
            )}

            <BenchmarksSubmissionsList
              rows={rows}
              dimmed={busy}
              activeRowKey={state.runKey}
              onSelectRow={(row) => {
                saveScrollSnapshot(row.key);
                updateState({ runKey: row.key }, "push");
              }}
              onBeforeNavigate={saveScrollSnapshot}
              locale={locale}
            />

            <Pagination
              page={resolvedPage}
              totalPages={pageCount}
              total={total}
              pageSize={state.pageSize}
              pageSizeOptions={ALLOWED_PAGE_SIZES}
              ready={ready}
              busy={busy}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
              locale={locale}
            />
          </>
        )}
      </div>

      <BenchmarksDossierDrawer
        row={activeUnifiedRow}
        onClose={() => updateState({ runKey: null }, "replace")}
        isCompared={activeUnifiedRow ? compare.has(activeUnifiedRow.key) : false}
        onToggleCompare={compare.toggle}
        onBeforeNavigate={() => saveScrollSnapshot(state.runKey ?? undefined)}
        securityPolicy={activePolicy}
        locale={locale}
      />
    </BenchmarksShell>
  );
}
