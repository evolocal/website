"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { BenchmarksSummaryBar } from "@/components/site/benchmarks-summary";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import {
  BenchmarksTabs,
  benchmarkPanelId,
  benchmarkTabId,
  type BenchmarkTabItem,
} from "@/components/site/benchmarks-tabs";
import { BenchmarksToolbar } from "@/components/site/benchmarks-toolbar";
import { useBenchmarkData, type CommunityStatus } from "@/components/site/use-benchmark-data";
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
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  AGENT_INTERACTION_SUITE,
  agentFacetOptions,
  contextTierFacetOptions,
  formatAgentName,
} from "@/modules/community/agent-interaction";
import { facetOptions, groupRows, resolveGroupBy } from "@/modules/community/benchmark-dimensions";
import {
  ASCENDING_FIRST,
  buildHardwareIndex,
  filterAggregateRows,
  filterRows,
  hardwareOptions,
  modelLabel,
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
import { matchesModelHostSource } from "@/modules/community/catalog-sources";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";

interface BenchmarksViewProps {
  officialBenchmarks?: OfficialBenchmarkEntry[];
  artifactMeta?: Record<string, CatalogArtifactMeta>;
  officialCatalogSha256?: string | null;
  locale?: Locale;
}

const LEGACY_COMMUNITY_ERROR_ZH = "加载社区实测数据失败";

function buildBenchmarkMatchMeta(
  row: BenchmarkRow,
  queryLower: string,
  locale: Locale,
): { tag: string; text: string; start: number; length: number } {
  const tags =
    locale === "zh"
      ? { model: "模型", quant: "量化", author: "作者", hardware: "硬件", engine: "引擎", agent: "Agent", suite: "题集", repo: "仓库" }
      : { model: "Model", quant: "Quant", author: "Author", hardware: "Hardware", engine: "Engine", agent: "Agent", suite: "Suite", repo: "Repo" };

  const title = modelLabel(row);
  const hardwareDisplay = formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale);
  const candidates: Array<{ tag: string; text: string }> = [
    { tag: tags.model, text: `${title} · ${hardwareDisplay} · ${row.engine}/${row.backend}` },
    { tag: tags.model, text: `${row.artifactId} · ${hardwareDisplay}` },
    ...(row.meta?.quantization ? [{ tag: tags.quant, text: `${title} (${row.meta.quantization}) · ${hardwareDisplay}` }] : []),
    ...(row.meta?.model_publisher || row.meta?.artifact_publisher || row.submitter
      ? [
          {
            tag: tags.author,
            text: `${[row.meta?.model_publisher, row.meta?.artifact_publisher, row.submitter].filter(Boolean).join(" / ")} · ${title}`,
          },
        ]
      : []),
    { tag: tags.hardware, text: `${hardwareDisplay} · ${title} · ${row.engine}` },
    { tag: tags.engine, text: `${row.engine} / ${row.backend} · ${title} · ${hardwareDisplay}` },
    ...(row.agentId
      ? [{ tag: tags.agent, text: `${formatAgentName(row.agentId)} · ${title} · ${hardwareDisplay}` }]
      : []),
    { tag: tags.suite, text: `${row.suite}@${row.bundleVersion} · ${title}` },
    ...(row.meta?.sources?.map((src) => ({
      tag: tags.repo,
      text: `${src.repo} (${src.platform}) · ${title}`,
    })) ?? []),
  ];

  for (const candidate of candidates) {
    const start = candidate.text.toLowerCase().indexOf(queryLower);
    if (start >= 0) {
      return { tag: candidate.tag, text: candidate.text, start, length: queryLower.length };
    }
  }

  // Row already passed filterRows() (e.g., matched via platform alias hf/ms/魔搭 or normalized hardwareKey).
  if (
    row.hardwareKey.toLowerCase().includes(queryLower) ||
    row.hardwareLabel.toLowerCase().includes(queryLower)
  ) {
    return { tag: tags.hardware, text: `${hardwareDisplay} · ${title}`, start: 0, length: hardwareDisplay.length };
  }
  const source =
    row.meta?.sources?.find((src) => matchesModelHostSource(queryLower, src)) ??
    row.meta?.sources?.[0];
  if (source) {
    const label = `${source.platform} · ${source.repo} · ${title}`;
    return { tag: tags.repo, text: label, start: 0, length: source.platform.length };
  }
  return { tag: tags.model, text: `${title} · ${hardwareDisplay}`, start: 0, length: title.length };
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
    const displayError =
      !error || (locale !== "zh" && error === LEGACY_COMMUNITY_ERROR_ZH)
        ? t.loadErrorFallback
        : error;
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
  locale: explicitLocale,
}: BenchmarksViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale);

  const { state, update, handleQueryString } = useBenchmarkUrlState();
  const tab = state.tab;
  const isCommunityTab = tab !== "official";

  const { official, artifactMeta: meta, community, status, error } = useBenchmarkData(
    officialBenchmarks,
    artifactMeta,
    {
      initialCatalogSha256: officialCatalogSha256,
      loadCommunity: isCommunityTab,
    },
  );
  const query = useDeferredValue(state.query);

  const hw = useMemo(
    () => buildHardwareIndex(official, community.submissions, community.aggregates),
    [official, community],
  );

  const rows = useMemo(
    () => ({
      official: official.map((row) => officialToRow(row, hw)),
      aggregates: filterAggregateRows(community.aggregates, meta, hw),
      submissions: community.submissions.map((row) => submissionToRow(row, meta[row.artifact_id], hw)),
    }),
    [official, community, meta, hw],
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

  // Section 7: Position bubble reading visible group headings (or model rows) while dragging.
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
    if (candidates.length === 0) return null;

    let current = candidates[0]!;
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

  // Section 5: Search match marks on page track when query is non-empty.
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
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
