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

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import { BenchmarksMatrixView } from "@/components/site/benchmarks-matrix-view";
import { BenchmarksParetoChart } from "@/components/site/benchmarks-pareto-chart";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { BenchmarksTrackControls } from "@/components/site/benchmarks-track-controls";
import { BenchmarksTrackKpiStrip } from "@/components/site/benchmarks-track-kpi";
import { BenchmarksTrackTable } from "@/components/site/benchmarks-track-table";
import { ModelSecurityBanner } from "@/components/site/model-security-banner";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { ListEmptyState } from "@/components/ui/list-state-feedback";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import {
  clearListReturnSnapshot,
  readListReturnSnapshot,
  restoreScrollInstant,
  saveListReturnSnapshot,
  scrollToListTop,
} from "@/lib/list-return-state";
import { scenarioFacetOptions } from "@/modules/community/agent-interaction";
import { facetOptions } from "@/modules/community/benchmark-dimensions";
import {
  ASCENDING_FIRST,
  hardwareOptions,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import {
  applyTrackViewPatch,
  defaultTrackViewState,
  hasActiveTrackFilters,
  parseTrackViewState,
  serializeTrackViewState,
  type TrackViewState,
} from "@/modules/community/benchmark-track-url";
import {
  buildUnifiedDataset,
  lookupRowByKey,
  rowsForScope,
  selectTrackEntries,
  type RankedTrackEntry,
} from "@/modules/community/benchmark-unified";
import { findBlockedQueryAdvisory } from "@/modules/community/model-security";

type BenchmarksTrackWorkspaceProps = BenchmarksHubViewProps & {
  track: ScoredTrackSlug;
};

type HistorySyncMode = "skip" | "replace" | "push";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function BenchmarksTrackWorkspace({
  track,
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksTrackWorkspaceProps) {
  const t = getBenchmarksHubMessages(locale);
  const trackCopy = t.tracks[track];
  const [state, setState] = useState<TrackViewState>(() => defaultTrackViewState(track));
  const [hydrated, setHydrated] = useState(false);
  const historyModeRef = useRef<HistorySyncMode>("skip");
  const lastSerializedRef = useRef<string | null>(null);
  const listTopRef = useRef<HTMLDivElement>(null);
  const restoredScrollRef = useRef(false);

  const returnKey = `benchmarks-track:${track}`;

  const syncFromQueryString = useCallback(
    (queryString: string) => {
      const normalized = queryString.replace(/^\?/, "");
      if (lastSerializedRef.current === normalized && hydrated) return;
      const parsed = parseTrackViewState(track, normalized);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeTrackViewState(track, parsed);
      setState(parsed);
      setHydrated(true);
    },
    [track, hydrated],
  );

  useEffect(() => {
    const onPopState = () => {
      const qs = window.location.search.replace(/^\?/, "");
      const parsed = parseTrackViewState(track, qs);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeTrackViewState(track, parsed);
      setState(parsed);
      setHydrated(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [track]);

  const update = useCallback(
    (patch: Partial<TrackViewState>, explicitMode?: "push" | "replace") => {
      setState((prev) => {
        const next = applyTrackViewPatch(prev, patch);
        const shouldPush =
          explicitMode === "push" ||
          (explicitMode === undefined &&
            ((patch.runKey !== undefined && patch.runKey !== null && patch.runKey !== prev.runKey) ||
              (patch.page !== undefined && patch.page !== prev.page) ||
              (patch.view !== undefined && patch.view !== prev.view)));
        historyModeRef.current = shouldPush ? "push" : "replace";
        return next;
      });
    },
    [],
  );

  const resetFilters = useCallback(() => {
    historyModeRef.current = "replace";
    setState(defaultTrackViewState(track));
  }, [track]);

  useEffect(() => {
    if (!hydrated) return;
    const mode = historyModeRef.current;
    const qs = serializeTrackViewState(track, state);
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
  }, [hydrated, track, state]);

  const {
    official,
    artifactMeta: meta,
    securityPolicy,
    community,
    status,
    error,
    retry,
  } = useBenchmarkData(officialBenchmarks, artifactMeta, {
    initialCatalogSha256: officialCatalogSha256,
    initialSecurityPolicy,
    loadCommunity: true,
  });

  const activePolicy = securityPolicy ?? initialSecurityPolicy ?? null;
  const deferredQuery = useDeferredValue(state.query);
  const effectiveState = useMemo(
    () => ({ ...state, query: deferredQuery }),
    [state, deferredQuery],
  );

  const dataset = useMemo(
    () =>
      buildUnifiedDataset({
        official,
        aggregates: community.aggregates,
        submissions: community.submissions,
        artifactMeta: meta,
        securityPolicy: activePolicy,
      }),
    [official, community, meta, activePolicy],
  );

  const scopeRows = useMemo(
    () => rowsForScope(dataset, track, state.source),
    [dataset, track, state.source],
  );

  const facetOpts = useMemo(
    () => ({
      hardware: hardwareOptions(scopeRows, dataset.hwIndex),
      engine: facetOptions(scopeRows, "engine"),
      quant: facetOptions(scopeRows, "quant"),
      scenario: track === "agent" ? scenarioFacetOptions(scopeRows, locale, true) : [],
    }),
    [scopeRows, dataset.hwIndex, track, locale],
  );

  const { entries, flatRows, isCapabilityMode } = useMemo(
    () => selectTrackEntries(dataset, track, effectiveState),
    [dataset, track, effectiveState],
  );

  const saveScrollSnapshot = useCallback(
    (openedItemKey?: string) => {
      if (typeof window === "undefined") return;
      saveListReturnSnapshot(returnKey, {
        scrollY: window.scrollY,
        openedItemKey: openedItemKey ?? state.runKey ?? undefined,
      });
    },
    [returnKey, state.runKey],
  );

  useEffect(() => {
    const onPageHide = () => {
      saveScrollSnapshot();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [saveScrollSnapshot]);

  useIsomorphicLayoutEffect(() => {
    if (!hydrated || restoredScrollRef.current || entries.length === 0) return;
    const snap = readListReturnSnapshot(returnKey);
    if (!snap) return;
    restoredScrollRef.current = true;
    const selector = snap.openedItemKey
      ? `[data-track-row="${CSS.escape(snap.openedItemKey)}"]`
      : undefined;
    restoreScrollInstant({ scrollY: snap.scrollY, itemSelector: selector });
    clearListReturnSnapshot(returnKey);
  }, [hydrated, entries.length, returnKey]);

  const blockedQueryAdvisory = useMemo(
    () => findBlockedQueryAdvisory(deferredQuery, activePolicy, dataset.blocked),
    [deferredQuery, activePolicy, dataset.blocked],
  );

  const activeRow = useMemo(
    () => lookupRowByKey(dataset, state.runKey),
    [dataset, state.runKey],
  );

  const activeOtherConfigs = useMemo(() => {
    if (!activeRow) return [];
    return dataset.unifiedByTrack[track].filter(
      (r) => r.artifactId === activeRow.artifactId && r.key !== activeRow.key,
    );
  }, [activeRow, dataset.unifiedByTrack, track]);

  const compare = useBenchmarkCompare();

  const onSort = useCallback(
    (key: SortKey) => {
      update(
        key === state.sort
          ? { dir: state.dir === "desc" ? "asc" : "desc" }
          : { sort: key, dir: ASCENDING_FIRST.has(key) ? "asc" : "desc" },
        "replace",
      );
    },
    [state.sort, state.dir, update],
  );

  const onSelectEntry = useCallback(
    (entry: RankedTrackEntry) => {
      saveScrollSnapshot(entry.row.key);
      update({ runKey: entry.row.key }, "push");
    },
    [saveScrollSnapshot, update],
  );

  const onPageChange = useCallback(
    (nextPage: number) => {
      update({ page: nextPage }, "push");
      scrollToListTop(listTopRef.current);
    },
    [update],
  );

  const onPageSizeChange = useCallback(
    (nextSize: number) => {
      update({ pageSize: nextSize, page: 1 }, "replace");
      scrollToListTop(listTopRef.current);
    },
    [update],
  );

  const trackCounts = useMemo(
    () => ({
      core: dataset.unifiedByTrack.core.length,
      vision: dataset.unifiedByTrack.vision.length,
      "os-ops": dataset.unifiedByTrack["os-ops"].length,
      agent: dataset.unifiedByTrack.agent.length,
    }),
    [dataset.unifiedByTrack],
  );

  const isTrackEmpty = scopeRows.length === 0 && !hasActiveTrackFilters(track, state);
  const syncing = status === "loading";

  return (
    <BenchmarksShell
      active={track}
      locale={locale}
      communityError={status === "error" ? (error ?? "") : null}
      onRetry={retry}
      counts={{
        official: dataset.officialTotalCount,
        community: dataset.communityTotalCount,
        byTrack: trackCounts,
        syncing,
      }}
    >
      <SearchParamsSync onChange={syncFromQueryString} />

      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink">
              {trackCopy.title}
            </h2>
            <p className="mt-1 max-w-[72ch] text-sm text-ink-2">{trackCopy.tagline}</p>
            <p
              data-track-workload={track}
              className="mt-1 max-w-[72ch] font-mono text-xs text-ink-3"
            >
              {trackCopy.predictsWorkload}
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-ink-3">
            {t.controls.countSummary(entries.length, scopeRows.length, isCapabilityMode)}
          </span>
        </div>

        <BenchmarksTrackKpiStrip track={track} rows={flatRows} locale={locale} />

        <BenchmarksTrackControls
          track={track}
          state={state}
          onChange={update}
          onReset={resetFilters}
          hardwareOptions={facetOpts.hardware}
          engineOptions={facetOpts.engine}
          quantOptions={facetOpts.quant}
          scenarioOptions={facetOpts.scenario}
          isCapabilityMode={isCapabilityMode}
          locale={locale}
        />

        {blockedQueryAdvisory && (
          <ModelSecurityBanner advisory={blockedQueryAdvisory} locale={locale} />
        )}

        <div ref={listTopRef} />

        {entries.length === 0 ? (
          <ListEmptyState
            kind={isTrackEmpty ? "empty" : "no-match"}
            message={isTrackEmpty ? t.controls.emptyTrack : trackCopy.empty}
            onReset={isTrackEmpty ? undefined : resetFilters}
            resetLabel={t.controls.resetAll}
            locale={locale}
          />
        ) : state.view === "pareto" ? (
          <BenchmarksParetoChart
            track={track}
            entries={entries}
            onSelectEntry={onSelectEntry}
            locale={locale}
          />
        ) : state.view === "matrix" ? (
          <BenchmarksMatrixView
            track={track}
            entries={entries}
            onSelectEntry={onSelectEntry}
            page={state.page}
            pageSize={state.pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            syncing={syncing}
            locale={locale}
          />
        ) : (
          <BenchmarksTrackTable
            track={track}
            entries={entries}
            sort={{ key: state.sort, dir: state.dir }}
            onSort={onSort}
            activeRunKey={state.runKey}
            onSelectEntry={onSelectEntry}
            comparedKeys={compare.keys}
            onToggleCompare={compare.toggle}
            page={state.page}
            pageSize={state.pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            syncing={syncing}
            locale={locale}
          />
        )}
      </div>

      <BenchmarksDossierDrawer
        row={activeRow}
        otherConfigs={activeOtherConfigs}
        onSelectOther={(next) => update({ runKey: next.key }, "push")}
        onClose={() => update({ runKey: null }, "replace")}
        isCompared={activeRow ? compare.has(activeRow.key) : false}
        onToggleCompare={compare.toggle}
        onBeforeNavigate={() => saveScrollSnapshot()}
        securityPolicy={activePolicy}
        locale={locale}
      />

      <BenchmarksCompareTray rowsByKey={dataset.rowsByKey} locale={locale} />
    </BenchmarksShell>
  );
}
