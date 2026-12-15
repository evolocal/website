"use client";

import { useDeferredValue, useMemo } from "react";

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
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { facetOptions, groupRows, resolveGroupBy } from "@/modules/community/benchmark-dimensions";
import {
  ASCENDING_FIRST,
  aggregateToRow,
  buildHardwareIndex,
  filterRows,
  hardwareOptions,
  officialToRow,
  sortRows,
  submissionToRow,
  summarize,
  type BenchmarkFilters,
  type BenchmarkGroup,
  type BenchmarkTab,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import { clearedFilters, hasActiveFilters } from "@/modules/community/benchmark-url-state";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";

interface BenchmarksViewProps {
  officialBenchmarks?: OfficialBenchmarkEntry[];
  artifactMeta?: Record<string, CatalogArtifactMeta>;
  locale?: Locale;
}

const LEGACY_COMMUNITY_ERROR_ZH = "加载社区实测数据失败";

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
  locale: explicitLocale,
}: BenchmarksViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale);

  const { official, artifactMeta: meta, community, status, error } = useBenchmarkData(
    officialBenchmarks,
    artifactMeta,
  );
  const { state, update, handleQueryString } = useBenchmarkUrlState();
  const query = useDeferredValue(state.query);

  const hw = useMemo(
    () => buildHardwareIndex(official, community.submissions, community.aggregates),
    [official, community],
  );

  const rows = useMemo(
    () => ({
      official: official.map((row) => officialToRow(row, hw)),
      aggregates: community.aggregates.map((row) => aggregateToRow(row, meta[row.artifact_id], hw)),
      submissions: community.submissions.map((row) => submissionToRow(row, meta[row.artifact_id], hw)),
    }),
    [official, community, meta, hw],
  );

  const options = useMemo(() => {
    const all = [...rows.official, ...rows.submissions, ...rows.aggregates];
    return {
      hardware: hardwareOptions([...rows.official, ...rows.submissions], hw, rows.aggregates),
      engine: facetOptions(all, "engine"),
      quant: facetOptions(all, "quant"),
      suite: facetOptions(all, "suite"),
    };
  }, [rows, hw]);

  const { hardware, platform, reasoning, engine, quant, suite, group, sort: sortKey, dir } = state;
  const filtered = useMemo(() => {
    const filters: BenchmarkFilters = { query, hardware, platform, reasoning, engine, quant, suite };
    const sort = { key: sortKey, dir };
    return {
      official: sortRows(filterRows(rows.official, filters), sort),
      aggregates: sortRows(filterRows(rows.aggregates, filters), sort),
      submissions: sortRows(filterRows(rows.submissions, filters), sort),
    };
  }, [rows, query, hardware, platform, reasoning, engine, quant, suite, sortKey, dir]);

  const groups: Record<BenchmarkTab, BenchmarkGroup[]> = useMemo(
    () => ({
      official: groupRows(filtered.official, resolveGroupBy(group, "official")),
      aggregates: groupRows(filtered.aggregates, resolveGroupBy(group, "aggregates")),
      submissions: groupRows(filtered.submissions, resolveGroupBy(group, "submissions")),
    }),
    [filtered, group],
  );

  const summary = useMemo(
    () => summarize(filtered.official, filtered.submissions),
    [filtered],
  );

  const communityReady = status === "ready";
  const communityCount = (count: number) =>
    communityReady ? count : status === "loading" ? null : 0;
  const tabs: BenchmarkTabItem[] = [
    { id: "official", label: t.tabs.items.official.tab, count: filtered.official.length },
    { id: "aggregates", label: t.tabs.items.aggregates.tab, count: communityCount(filtered.aggregates.length) },
    { id: "submissions", label: t.tabs.items.submissions.tab, count: communityCount(filtered.submissions.length) },
  ];

  const onSort = (key: SortKey) =>
    update(
      key === state.sort
        ? { dir: state.dir === "desc" ? "asc" : "desc" }
        : { sort: key, dir: ASCENDING_FIRST.has(key) ? "asc" : "desc" },
    );

  const hasFilters = hasActiveFilters(state);
  const resetFilters = () => update(clearedFilters());

  const tab = state.tab;
  const groupBy = resolveGroupBy(group, tab);
  const showRank = tab !== "submissions" && hardware !== "all";
  const isCommunityTab = tab !== "official";
  const loadedTotal = tab === "aggregates" ? community.aggregateTotal : community.submissionTotal;
  const loadedCount = tab === "aggregates" ? community.aggregates.length : community.submissions.length;

  const tableKey = [tab, query, hardware, platform, reasoning, engine, quant, suite, group, sortKey, dir].join("|");

  return (
    <div className="space-y-6">
      <SearchParamsSync onChange={handleQueryString} />
      <BenchmarksSummaryBar summary={summary} locale={locale} />

      <div className="z-20 bg-paper md:sticky md:top-[72px]">
        <BenchmarksToolbar
          state={state}
          onChange={update}
          onSort={onSort}
          hardwareOptions={options.hardware}
          engineOptions={options.engine}
          quantOptions={options.quant}
          suiteOptions={options.suite}
          hasFilters={hasFilters}
          onResetFilters={resetFilters}
          locale={locale}
        />
        <div className="mt-4">
          <BenchmarksTabs
            items={tabs}
            active={tab}
            onChange={(next) => update({ tab: next })}
            locale={locale}
          />
        </div>
      </div>

      <section
        id={benchmarkPanelId(tab)}
        role="tabpanel"
        aria-labelledby={benchmarkTabId(tab)}
      >
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="text-[22px] font-normal leading-[28px] tracking-[-0.02em] text-ink">
            {t.tabs.items[tab].title}
          </h2>
          <span className="font-mono text-xs tracking-[0.08em] text-ink-3">
            {t.table.formatRowCount(tab, filtered[tab].length)}
            {groupBy !== "none" && ` · ${t.table.formatGroupCount(groupBy, groups[tab].length)}`}
          </span>
        </div>

        {isCommunityTab && !communityReady ? (
          <CommunityNotice status={status} error={error} locale={locale} />
        ) : (
          <>
            {isCommunityTab && loadedTotal > loadedCount && (
              <p className="mb-3 border-l-2 border-amber pl-3 text-xs text-ink-2">
                {t.community.partialLoadedNotice(loadedTotal, loadedCount)}
              </p>
            )}
            {groups[tab].length === 0 ? (
              <div className="border-y border-rule py-8 text-sm text-ink-2">
                {t.tabs.items[tab].empty}
                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="ml-2 cursor-pointer text-seal underline-offset-4 hover:underline"
                  >
                    {t.community.clearAllFilters}
                  </button>
                )}
              </div>
            ) : (
              <BenchmarkTable
                key={tableKey}
                kind={tab}
                groups={groups[tab]}
                groupBy={groupBy}
                showRank={showRank}
                sort={{ key: sortKey, dir }}
                onSort={onSort}
                locale={locale}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
