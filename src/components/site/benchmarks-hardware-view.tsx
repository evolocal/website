"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import {
  BenchmarksHardwareRuns,
  defaultDirForHardwareSort,
  HARDWARE_SORT_KEYS,
  HardwareProfileKpiGrid,
  HardwareShowdownCard,
  type HardwareSortKey,
} from "@/components/site/benchmarks-hardware-runs";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { FoldableSection } from "@/components/ui/foldable-section";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { scrollToListTop } from "@/lib/list-return-state";
import { cn } from "@/lib/utils";
import { buildHardwareProfiles } from "@/modules/community/benchmark-entities";
import {
  HARDWARE_VENDORS,
  type HardwareVendor,
} from "@/modules/community/benchmark-hardware-taxonomy";
import { sortRows, type SortDir } from "@/modules/community/benchmark-rows";
import {
  SCORED_TRACK_SLUGS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  lookupRowByKey,
} from "@/modules/community/benchmark-unified";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { parseStrictPositiveInt } from "@/modules/content/filters";

interface HardwareViewState {
  vendor: HardwareVendor | "all";
  hw: string | null;
  track: ScoredTrackSlug | "all";
  sort: HardwareSortKey;
  dir: SortDir;
  page: number;
  pageSize: number;
  runKey: string | null;
}

type HistoryMode = "skip" | "replace" | "push";

const DEFAULT_HW_STATE: HardwareViewState = {
  vendor: "all",
  hw: null,
  track: "all",
  sort: "pass_rate",
  dir: "desc",
  page: 1,
  pageSize: DEFAULT_LIST_PAGE_SIZE,
  runKey: null,
};

function parseHardwareViewState(queryString: string): HardwareViewState {
  const params = new URLSearchParams(queryString);
  const rawVendor = params.get("vendor")?.trim().toLowerCase() ?? "";
  const vendor: HardwareVendor | "all" =
    HARDWARE_VENDORS.find((v) => v === rawVendor) ?? "all";
  const rawHw = params.get("hw")?.trim().toLowerCase() ?? "";
  const rawTrack = params.get("track")?.trim().toLowerCase() ?? "";
  const track: ScoredTrackSlug | "all" =
    SCORED_TRACK_SLUGS.find((s) => s === rawTrack) ?? "all";
  const rawSort = params.get("sort")?.trim().toLowerCase() ?? "";
  const sort: HardwareSortKey =
    HARDWARE_SORT_KEYS.find((k) => k === rawSort) ?? "pass_rate";
  const rawDir = params.get("dir")?.trim().toLowerCase();
  const dir: SortDir = rawDir === "asc" || rawDir === "desc" ? rawDir : "desc";
  const page = parseStrictPositiveInt(params.get("page")) ?? 1;
  const rawPageSize = parseStrictPositiveInt(params.get("pageSize"), 100);
  const pageSize =
    rawPageSize !== undefined && ALLOWED_PAGE_SIZES.some((s) => s === rawPageSize)
      ? rawPageSize
      : DEFAULT_LIST_PAGE_SIZE;
  const rawRun = params.get("run")?.trim() ?? "";

  return {
    vendor,
    hw: rawHw || null,
    track,
    sort,
    dir,
    page,
    pageSize,
    runKey: rawRun || null,
  };
}

function serializeHardwareViewState(state: HardwareViewState): string {
  const params = new URLSearchParams();
  if (state.vendor !== "all") params.set("vendor", state.vendor);
  if (state.hw) params.set("hw", state.hw);
  if (state.track !== "all") params.set("track", state.track);
  if (state.sort !== "pass_rate") params.set("sort", state.sort);
  if (state.dir !== "desc") params.set("dir", state.dir);
  if (state.pageSize !== DEFAULT_LIST_PAGE_SIZE) params.set("pageSize", String(state.pageSize));
  if (state.page > 1) params.set("page", String(state.page));
  if (state.runKey) params.set("run", state.runKey);
  return params.toString();
}

export function BenchmarksHardwareView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.hardwarePage;
  const [state, setState] = useState<HardwareViewState>(DEFAULT_HW_STATE);
  const [hydrated, setHydrated] = useState(false);
  const historyModeRef = useRef<HistoryMode>("skip");
  const lastSerializedRef = useRef<string | null>(null);
  const listTopRef = useRef<HTMLDivElement>(null);
  const compare = useBenchmarkCompare();

  const handleQueryString = useCallback(
    (qs: string) => {
      const normalized = qs.replace(/^\?/, "");
      if (lastSerializedRef.current === normalized && hydrated) return;
      const parsed = parseHardwareViewState(normalized);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeHardwareViewState(parsed);
      setState(parsed);
      setHydrated(true);
    },
    [hydrated],
  );

  useEffect(() => {
    const onPopState = () => {
      const qs = window.location.search.replace(/^\?/, "");
      const parsed = parseHardwareViewState(qs);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeHardwareViewState(parsed);
      setState(parsed);
      setHydrated(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const mode = historyModeRef.current;
    const qs = serializeHardwareViewState(state);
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
    (patch: Partial<HardwareViewState>, mode: "push" | "replace") => {
      historyModeRef.current = mode;
      setState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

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

  const allProfiles = useMemo(() => buildHardwareProfiles(dataset, "unified"), [dataset]);
  const visibleProfiles = useMemo(
    () =>
      state.vendor === "all"
        ? allProfiles
        : allProfiles.filter((p) => p.classified.vendor === state.vendor),
    [allProfiles, state.vendor],
  );

  const activeProfile = useMemo(() => {
    if (visibleProfiles.length === 0) return null;
    if (state.hw) {
      const matched = visibleProfiles.find((p) => p.key === state.hw);
      if (matched) return matched;
    }
    return visibleProfiles[0] ?? null;
  }, [visibleProfiles, state.hw]);

  const sortedRows = useMemo(() => {
    if (!activeProfile) return [];
    const base =
      state.track === "all"
        ? activeProfile.rows
        : activeProfile.rows.filter((row) => row.track === state.track);
    return sortRows(base, { key: state.sort, dir: state.dir });
  }, [activeProfile, state.track, state.sort, state.dir]);

  const activeRow = useMemo(
    () => lookupRowByKey(dataset, state.runKey),
    [dataset, state.runKey],
  );

  const handleSort = (key: HardwareSortKey) => {
    if (key === state.sort) {
      updateState({ dir: state.dir === "desc" ? "asc" : "desc", page: 1 }, "replace");
    } else {
      updateState({ sort: key, dir: defaultDirForHardwareSort(key), page: 1 }, "replace");
    }
  };

  return (
    <BenchmarksShell
      active="hardware"
      locale={locale}
      communityError={status === "error" ? (error ?? "") : null}
      onRetry={retry}
      counts={{
        official: dataset.officialTotalCount,
        community: dataset.communityTotalCount,
        syncing: status === "loading",
      }}
    >
      <SearchParamsSync onChange={handleQueryString} />

      <div className="space-y-5">
        <div>
          <p className="token-label text-ink-3">HARDWARE MATRIX</p>
          <h2 className="mt-1 text-2xl font-normal tracking-[-0.02em] text-ink">{t.heading}</h2>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-2">{t.subtitle}</p>
        </div>

        <div className="space-y-3 border border-rule-strong bg-surface-subtle p-3 sm:p-4">
          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto overflow-y-hidden font-mono text-xs sm:flex-wrap sm:overflow-visible">
            <button
              type="button"
              aria-pressed={state.vendor === "all"}
              onClick={() => updateState({ vendor: "all", hw: null, page: 1 }, "replace")}
              className={cn(
                "inline-flex h-8 max-sm:min-h-11 shrink-0 whitespace-nowrap cursor-pointer items-center border px-3 py-0 leading-4 transition-colors",
                state.vendor === "all"
                  ? "border-seal bg-surface-selected text-seal"
                  : "border-rule-strong bg-paper text-ink-2 hover:border-ink hover:text-ink",
              )}
            >
              <span className="optical-trim">
                {t.vendorAll} ({allProfiles.length})
              </span>
            </button>
            {HARDWARE_VENDORS.map((v) => {
              const count = allProfiles.filter((p) => p.classified.vendor === v).length;
              if (count === 0) return null;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={state.vendor === v}
                  onClick={() => updateState({ vendor: v, hw: null, page: 1 }, "replace")}
                  className={cn(
                    "inline-flex h-8 max-sm:min-h-11 shrink-0 whitespace-nowrap cursor-pointer items-center border px-3 py-0 leading-4 transition-colors",
                    state.vendor === v
                      ? "border-seal bg-surface-selected text-seal"
                      : "border-rule-strong bg-paper text-ink-2 hover:border-ink hover:text-ink",
                  )}
                >
                  <span className="optical-trim">
                    {t.vendors[v]} ({count})
                  </span>
                </button>
              );
            })}
          </div>

          <FoldableSection
            collapsedHeight={96}
            fadeHeight={40}
            minHiddenHeight={56}
            openLabel={t.showAllDevices(visibleProfiles.length)}
            closeLabel={t.collapseDevices}
            locale={locale}
          >
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {visibleProfiles.map((profile) => {
                const active = activeProfile?.key === profile.key;
                return (
                  <button
                    key={profile.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateState({ hw: profile.key, page: 1 }, "push")}
                    className={cn(
                      "inline-flex h-9 max-sm:min-h-11 cursor-pointer items-center gap-2 border px-3 py-0 font-mono text-xs leading-4 transition-colors",
                      active
                        ? "border-seal bg-surface-selected text-seal"
                        : "border-rule bg-paper text-ink hover:border-ink",
                    )}
                  >
                    <span className="optical-trim">
                      {formatHardwareDisplay(profile.key, profile.label, locale)}
                    </span>
                    <span className="optical-trim tabular-nums text-ink-3">{profile.totalRows}</span>
                  </button>
                );
              })}
            </div>
          </FoldableSection>
        </div>

        {!activeProfile ? (
          <div className="border-y border-rule py-8 text-sm text-ink-2">{t.noHardware}</div>
        ) : (
          <div className="space-y-5">
            <HardwareProfileKpiGrid profile={activeProfile} locale={locale} />

            <HardwareShowdownCard
              profile={activeProfile}
              onSelectRun={(key) => updateState({ runKey: key }, "push")}
              locale={locale}
            />

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <button
                type="button"
                aria-pressed={state.track === "all"}
                onClick={() => updateState({ track: "all", page: 1 }, "replace")}
                className={cn(
                  "inline-flex h-7 max-sm:min-h-11 cursor-pointer items-center border px-3 py-0 leading-4",
                  state.track === "all"
                    ? "border-seal bg-surface-selected text-seal"
                    : "border-rule-strong text-ink-2 hover:border-ink",
                )}
              >
                <span className="optical-trim">
                  {t.trackFilterAll} ({activeProfile.rows.length})
                </span>
              </button>
              {SCORED_TRACK_SLUGS.map((slug) => {
                const count = activeProfile.rows.filter((r) => r.track === slug).length;
                if (count === 0) return null;
                return (
                  <button
                    key={slug}
                    type="button"
                    aria-pressed={state.track === slug}
                    onClick={() => updateState({ track: slug, page: 1 }, "replace")}
                    className={cn(
                      "inline-flex h-7 max-sm:min-h-11 cursor-pointer items-center border px-3 py-0 leading-4",
                      state.track === slug
                        ? "border-seal bg-surface-selected text-seal"
                        : "border-rule-strong text-ink-2 hover:border-ink",
                    )}
                  >
                    <span className="optical-trim">
                      {hub.scoredTrackNames[slug]} ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div ref={listTopRef} />

            <BenchmarksHardwareRuns
              rows={sortedRows}
              sortKey={state.sort}
              sortDir={state.dir}
              onSort={handleSort}
              onToggleDir={() =>
                updateState({ dir: state.dir === "desc" ? "asc" : "desc", page: 1 }, "replace")
              }
              page={state.page}
              pageSize={state.pageSize}
              onPageChange={(nextPage) => {
                updateState({ page: nextPage }, "push");
                scrollToListTop(listTopRef.current);
              }}
              onPageSizeChange={(nextSize) => {
                updateState({ pageSize: nextSize, page: 1 }, "replace");
                scrollToListTop(listTopRef.current);
              }}
              activeRunKey={state.runKey}
              onSelectRun={(key) => updateState({ runKey: key }, "push")}
              comparedKeys={compare.keys}
              onToggleCompare={compare.toggle}
              syncing={status === "loading"}
              onResetTrack={
                state.track !== "all"
                  ? () => updateState({ track: "all", page: 1 }, "replace")
                  : undefined
              }
              locale={locale}
            />
          </div>
        )}
      </div>

      <BenchmarksDossierDrawer
        row={activeRow}
        onClose={() => updateState({ runKey: null }, "replace")}
        isCompared={activeRow ? compare.has(activeRow.key) : false}
        onToggleCompare={compare.toggle}
        securityPolicy={activePolicy}
        locale={locale}
      />

      <BenchmarksCompareTray rowsByKey={dataset.rowsByKey} locale={locale} />
    </BenchmarksShell>
  );
}
