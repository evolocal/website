"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { buildBenchmarkMatchMeta } from "@/components/site/benchmarks-match-meta";
import { BenchmarksSummaryBar } from "@/components/site/benchmarks-summary";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import {
  BenchmarksTabs,
  benchmarkPanelId,
  benchmarkTabId,
  type BenchmarkTabItem,
} from "@/components/site/benchmarks-tabs";
import { BenchmarksToolbar } from "@/components/site/benchmarks-toolbar";
import { ModelSecurityBanner } from "@/components/site/model-security-banner";
import {
  resolveCommunityErrorMessage,
  useBenchmarkData,
  type CommunityStatus,
} from "@/components/site/use-benchmark-data";
import { useBenchmarkUrlState } from "@/components/site/use-benchmark-url-state";
import {
  extractMatchSnippet,
  usePageScrollbarActions,
  usePageScrollbarGroupResolver,
  type PageSearchMatch,
} from "@/components/ui/scroll-area";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  AGENT_INTERACTION_SUITE,
  agentFacetOptions,
  contextTierFacetOptions,
} from "@/modules/community/agent-interaction";
import { facetOptions, groupRows, resolveGroupBy } from "@/modules/community/benchmark-dimensions";
import {
  ASCENDING_FIRST,
  buildHardwareIndex,
  filterAggregateRows,
  filterRows,
  hardwareOptions,
  officialToRow,
  sortRows,
  submissionToRow,
  summarize,
  type BenchmarkFilters,
  type BenchmarkGroup,
  type BenchmarkRow,
  type BenchmarkTab,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import { clearedFilters, hasActiveFilters } from "@/modules/community/benchmark-url-state";
import {
  findBlockedQueryAdvisory,
  matchBlockedRowAdvisory,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
} from "@/modules/community/model-security";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";

interface BenchmarksViewCatalogProps {
  officialBenchmarks?: OfficialBenchmarkEntry[];
  artifactMeta?: Record<string, CatalogArtifactMeta>;
  officialCatalogSha256?: string | null;
}

interface BenchmarksViewPresentationProps {
  securityPolicy?: ModelSecurityPolicy | null;
  locale?: Locale;
}

type BenchmarksViewProps = BenchmarksViewCatalogProps & BenchmarksViewPresentationProps;

function partitionBlockedRows(
  rows: readonly BenchmarkRow[],
  policy: ModelSecurityPolicy | null,
): { visible: BenchmarkRow[]; blocked: Array<{ row: BenchmarkRow; advisory: SecurityAdvisory }> } {
  const visible: BenchmarkRow[] = [];
  const blocked: Array<{ row: BenchmarkRow; advisory: SecurityAdvisory }> = [];
  for (const row of rows) {
    const advisory = matchBlockedRowAdvisory(row, policy);
    if (advisory) blocked.push({ row, advisory });
    else visible.push(row);
  }
  return { visible, blocked };
}

function CommunityNotice({
  status,
  error,
  locale,
}: {
  status: CommunityStatus;
  error: string | null;
  locale: Locale;
}) {
  const t = getBenchmarksMessages(locale).community;
  if (status === "unconfigured") {
    return (
      <div className="border-y border-rule py-6 text-sm text-ink-2">
        {t.unconfigured}
      </div>
    );
  }
  if (status === "error") {
    const displayError = resolveCommunityErrorMessage(error, t.loadErrorFallback);
    return <div className="border border-red bg-red-tint p-4 text-sm text-red">{displayError}</div>;
  }
  return (
    <div className="border-y border-rule py-6 font-mono text-xs text-ink-3">{t.loading}</div>
  );
}

export function BenchmarksView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale: explicitLocale,
}: BenchmarksViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale);

  const { state, update, handleQueryString } = useBenchmarkUrlState();
  const tab = state.tab;
  const isCommunityTab = tab !== "official";

  const {
    official,
    artifactMeta: meta,
    securityPolicy: loadedSecurityPolicy,
    community,
    status,
    error,
  } = useBenchmarkData(officialBenchmarks, artifactMeta, {
    initialCatalogSha256: officialCatalogSha256,
    initialSecurityPolicy,
    loadCommunity: isCommunityTab,
  });
  const activeSecurityPolicy = loadedSecurityPolicy ?? initialSecurityPolicy ?? null;
  const query = useDeferredValue(state.query);

  const hw = useMemo(
    () => buildHardwareIndex(official, community.submissions, community.aggregates),
    [official, community],
  );

  const partitioned = useMemo(() => {
    const officialPart = partitionBlockedRows(
      official.map((row) => officialToRow(row, hw)),
      activeSecurityPolicy,
    );
    const aggPart = partitionBlockedRows(
      filterAggregateRows(community.aggregates, meta, hw),
      activeSecurityPolicy,
    );
    const subPart = partitionBlockedRows(
      community.submissions.map((row) => submissionToRow(row, meta[row.artifact_id], hw)),
      activeSecurityPolicy,
    );
    return {
      rows: {
        official: officialPart.visible,
        aggregates: aggPart.visible,
        submissions: subPart.visible,
      },
      blocked: [...officialPart.blocked, ...aggPart.blocked, ...subPart.blocked],
    };
  }, [official, community, meta, hw, activeSecurityPolicy]);
  const rows = partitioned.rows;
  const blockedQueryAdvisory = useMemo(
    () => findBlockedQueryAdvisory(query, activeSecurityPolicy, partitioned.blocked),
    [query, activeSecurityPolicy, partitioned.blocked],
  );

  const { hardware, platform, reasoning, tuning, engine, quant, suite, agent, contextTier, group, sort: sortKey, dir } = state;
  const options = useMemo(() => {
    const all = [...rows.official, ...rows.submissions, ...rows.aggregates];
    const includeAgentDefaults = suite === AGENT_INTERACTION_SUITE;
    return {
      hardware: hardwareOptions([...rows.official, ...rows.submissions], hw, rows.aggregates),
      engine: facetOptions(all, "engine"),
      quant: facetOptions(all, "quant"),
      suite: facetOptions(all, "suite"),
      agent: agentFacetOptions(all, includeAgentDefaults),
      contextTier: contextTierFacetOptions(all, includeAgentDefaults),
    };
  }, [rows, hw, suite]);

  const hasFilters = hasActiveFilters(state);
  const hasDeferredFilters = hasActiveFilters({ ...state, query });
  const groupBy = resolveGroupBy(group, tab);

  const activeFiltered = useMemo(() => {
    const filters: BenchmarkFilters = {
      query, hardware, platform, reasoning, tuning, engine, quant, suite, agent, contextTier,
    };
    return filterRows(rows[tab], filters);
  }, [rows, tab, query, hardware, platform, reasoning, tuning, engine, quant, suite, agent, contextTier]);

  const activeSorted = useMemo(
    () => sortRows(activeFiltered, { key: sortKey, dir }),
    [activeFiltered, sortKey, dir],
  );

  const activeGroups: BenchmarkGroup[] = useMemo(
    () => groupRows(activeSorted, groupBy),
    [activeSorted, groupBy],
  );

  const communityReady = status === "ready";
  const summary = useMemo(() => {
    if (!hasDeferredFilters) {
      return summarize(rows.official, communityReady ? rows.submissions : null);
    }
    if (tab === "official") {
      return summarize(activeSorted, null);
    }
    if (!communityReady) {
      return summarize(null, null);
    }
    return summarize(null, activeSorted, {
      communityKind: tab === "aggregates" ? "aggregates" : "submissions",
    });
  }, [hasDeferredFilters, rows.official, rows.submissions, communityReady, tab, activeSorted]);
  const tabCount = (id: BenchmarkTab): number | null | undefined => {
    if (id !== "official" && !communityReady) {
      if (status === "loading") return null;
      if (status === "idle") return undefined;
      return 0;
    }
    if (id === tab) return activeSorted.length;
    return hasDeferredFilters ? undefined : rows[id].length;
  };
  const tabs: BenchmarkTabItem[] = [
    { id: "official", label: t.tabs.items.official.tab, count: tabCount("official") },
    { id: "aggregates", label: t.tabs.items.aggregates.tab, count: tabCount("aggregates") },
    { id: "submissions", label: t.tabs.items.submissions.tab, count: tabCount("submissions") },
  ];

  const onSort = (key: SortKey) =>
    update(
      key === state.sort
        ? { dir: state.dir === "desc" ? "asc" : "desc" }
        : { sort: key, dir: ASCENDING_FIRST.has(key) ? "asc" : "desc" },
    );

  const resetFilters = () => update(clearedFilters());

  const showRank = tab !== "submissions" && hardware !== "all";
  const loadedTotal = tab === "aggregates" ? community.aggregateTotal : community.submissionTotal;
  const loadedCount = tab === "aggregates" ? community.aggregates.length : community.submissions.length;

  const tableKey = [tab, query, hardware, platform, reasoning, tuning, engine, quant, suite, agent, contextTier, group, sortKey, dir].join("|");

  const panelRef = useRef<HTMLElement>(null);
  const pageScrollbarActions = usePageScrollbarActions();
  const [activeMatch, setActiveMatch] = useState<{ key: string; tableKey: string } | null>(null);
  const activeMatchKey = activeMatch?.tableKey === tableKey ? activeMatch.key : null;
  const activeMatchKeyRef = useRef<string | null>(null);
  useEffect(() => {
    activeMatchKeyRef.current = activeMatchKey;
  }, [activeMatchKey]);

  const activeRowsByKey = useMemo(() => {
    const map = new Map<string, BenchmarkRow>();
    for (const row of activeSorted) {
      map.set(row.key, row);
    }
    return map;
  }, [activeSorted]);

  const resolveVisibleGroup = useCallback((viewportCenterY: number): string | null => {
    const panel = panelRef.current;
    if (!panel) return null;
    const collect = (selector: string) => {
      const out: Array<{ label: string; top: number }> = [];
      for (const el of panel.querySelectorAll<HTMLElement>(selector)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const label = el.dataset.sbGroupHeading ?? el.dataset.sbRowGroup;
        if (label) out.push({ label, top: r.top });
      }
      return out;
    };
    const dimensionNodes = collect("[data-sb-group-heading]");
    const candidates = dimensionNodes.length > 0 ? dimensionNodes : collect("[data-sb-row-group]");
    const firstCandidate = candidates[0];
    if (!firstCandidate) return null;

    let current = firstCandidate;
    for (const item of candidates) {
      if (item.top <= viewportCenterY) {
        current = item;
      } else {
        break;
      }
    }
    return current.label;
  }, []);

  usePageScrollbarGroupResolver(resolveVisibleGroup);

  useEffect(() => {
    if (!pageScrollbarActions) return;
    const trimmed = query.trim();
    if (!trimmed) {
      pageScrollbarActions.setMatches([]);
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;
    const qLower = trimmed.toLowerCase();

    let lastVisibleRow: HTMLElement | null = null;
    const findFirstVisibleRow = (): HTMLElement | null => {
      const nodes = panel.querySelectorAll<HTMLElement>("[data-sb-match-row]");
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return el;
      }
      return null;
    };

    const syncMatches = () => {
      const nodes = panel.querySelectorAll<HTMLElement>("[data-sb-match-row]");
      const matches: PageSearchMatch[] = [];
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const rowKey = el.dataset.sbMatchRow;
        if (!rowKey) continue;
        const row = activeRowsByKey.get(rowKey);
        if (!row) continue;
        const hit = buildBenchmarkMatchMeta(row, qLower, locale);
        matches.push({
          id: rowKey,
          element: el,
          tag: hit.tag,
          snippet: extractMatchSnippet(hit.text, hit.start, hit.length),
        });
      }
      lastVisibleRow = matches[0]?.element ?? null;
      const prevId = activeMatchKeyRef.current;
      const keptId = prevId && matches.some((m) => m.id === prevId) ? prevId : null;
      pageScrollbarActions.setMatches(matches, {
        currentId: keptId,
        onSelect: (id) => setActiveMatch({ key: id, tableKey }),
      });
    };

    const frameId = window.requestAnimationFrame(syncMatches);
    const observer = new MutationObserver(() => syncMatches());
    observer.observe(panel, { childList: true, subtree: true });

    const resizeObserver = new ResizeObserver(() => {
      if (findFirstVisibleRow() !== lastVisibleRow) {
        syncMatches();
      }
    });
    resizeObserver.observe(panel);

    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      resizeObserver.disconnect();
      pageScrollbarActions.setMatches([]);
    };
  }, [pageScrollbarActions, query, activeRowsByKey, locale, tableKey]);

  return (
    <div className="space-y-6">
      <SearchParamsSync onChange={handleQueryString} />
      <BenchmarksSummaryBar
        summary={summary}
        suite={suite}
        loading={isCommunityTab && status === "loading"}
        tuningFilter={tuning}
        onSelectTuningFilter={(next) => update({ tuning: next })}
        locale={locale}
      />

      <div className="@container z-20 border-b border-rule bg-paper md:sticky md:top-[72px]">
        <BenchmarksToolbar
          tabs={
            <BenchmarksTabs
              items={tabs}
              active={tab}
              onChange={(next) => update({ tab: next })}
              borderless
              locale={locale}
            />
          }
          state={state}
          onChange={update}
          onSort={onSort}
          hardwareOptions={options.hardware}
          engineOptions={options.engine}
          quantOptions={options.quant}
          suiteOptions={options.suite}
          agentOptions={options.agent}
          contextTierOptions={options.contextTier}
          hasFilters={hasFilters}
          onResetFilters={resetFilters}
          locale={locale}
        />
      </div>

      <section
        ref={panelRef}
        id={benchmarkPanelId(tab)}
        role="tabpanel"
        aria-labelledby={benchmarkTabId(tab)}
      >
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="text-[22px] font-normal leading-[28px] tracking-[-0.02em] text-ink">
            {t.tabs.items[tab].title}
          </h2>
          <span className="font-mono text-xs tracking-[0.08em] text-ink-3">
            {t.table.formatRowCount(tab, activeSorted.length)}
            {groupBy !== "none" && ` · ${t.table.formatGroupCount(groupBy, activeGroups.length)}`}
          </span>
        </div>

        {blockedQueryAdvisory && (
          <ModelSecurityBanner advisory={blockedQueryAdvisory} locale={locale} className="mb-4" />
        )}

        {isCommunityTab && !communityReady ? (
          <CommunityNotice status={status} error={error} locale={locale} />
        ) : (
          <>
            {isCommunityTab && loadedTotal > loadedCount && (
              <p className="mb-3 border-s-2 border-amber ps-3 text-xs text-ink-2">
                {t.community.partialLoadedNotice(loadedTotal, loadedCount)}
              </p>
            )}
            {activeGroups.length === 0 ? (
              <div className="border-y border-rule py-8 text-sm text-ink-2">
                {t.tabs.items[tab].empty}
                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="ms-2 cursor-pointer text-seal underline-offset-4 hover:underline"
                  >
                    {t.community.clearAllFilters}
                  </button>
                )}
              </div>
            ) : (
              <BenchmarkTable
                key={tableKey}
                kind={tab}
                groups={activeGroups}
                groupBy={groupBy}
                showRank={showRank}
                sort={{ key: sortKey, dir }}
                onSort={onSort}
                suite={suite}
                activeMatchKey={activeMatchKey}
                locale={locale}
                securityPolicy={activeSecurityPolicy}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
