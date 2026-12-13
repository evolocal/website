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
}

const TAB_META: Record<BenchmarkTab, { tab: string; title: string; unit: string; rowUnit: string }> = {
  official: { tab: "官方基线", title: "官方目录基线实测", unit: "个模型", rowUnit: "条" },
  aggregates: { tab: "社区聚合", title: "社区同硬件聚合中位数", unit: "个模型", rowUnit: "组" },
  submissions: { tab: "社区明细", title: "最新收录社区实测", unit: "条", rowUnit: "条" },
};

const GROUP_UNIT: Partial<Record<string, string>> = {
  hardware: "种硬件",
  engine: "种引擎",
  quant: "种量化",
};

const EMPTY_TEXT: Record<BenchmarkTab, string> = {
  official: "没有符合当前条件的官方基线实测记录。",
  aggregates:
    "暂无符合条件的社区聚合实测。在 InferYard Studio 或 CLI 登录并分享已封存测评后，经核实即可在此汇总。",
  submissions: "暂无符合条件的社区单条实测记录。",
};

function CommunityNotice({ status, error }: { status: CommunityStatus; error: string | null }) {
  if (status === "unconfigured") {
    return (
      <div className="border-y border-rule py-6 text-sm text-ink-2">
        当前环境未配置 Supabase 客户端变量，社区实测数据将在配置完成后自动加载。
      </div>
    );
  }
  if (status === "error") {
    return <div className="border border-red bg-red-tint p-4 text-sm text-red">{error}</div>;
  }
  return (
    <div className="border-y border-rule py-6 font-mono text-xs text-ink-3">正在加载社区实测数据...</div>
  );
}

export function BenchmarksView({
  officialBenchmarks = [],
  artifactMeta = {},
}: BenchmarksViewProps) {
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
    { id: "official", label: TAB_META.official.tab, count: filtered.official.length },
    { id: "aggregates", label: TAB_META.aggregates.tab, count: communityCount(filtered.aggregates.length) },
    { id: "submissions", label: TAB_META.submissions.tab, count: communityCount(filtered.submissions.length) },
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

  const groupUnit = GROUP_UNIT[groupBy] ?? TAB_META[tab].unit;

  const tableKey = [tab, query, hardware, platform, reasoning, engine, quant, suite, group, sortKey, dir].join("|");

  return (
    <div className="space-y-6">
      <SearchParamsSync onChange={handleQueryString} />
      <BenchmarksSummaryBar summary={summary} />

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
        />
        <div className="mt-4">
          <BenchmarksTabs items={tabs} active={tab} onChange={(next) => update({ tab: next })} />
        </div>
      </div>

      <section
        id={benchmarkPanelId(tab)}
        role="tabpanel"
        aria-labelledby={benchmarkTabId(tab)}
      >
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="text-[22px] font-normal leading-[28px] tracking-[-0.02em] text-ink">
            {TAB_META[tab].title}
          </h2>
          <span className="font-mono text-xs tracking-[0.08em] text-ink-3">
            {filtered[tab].length} {TAB_META[tab].rowUnit}
            {groupBy !== "none" && ` · ${groups[tab].length} ${groupUnit}`}
          </span>
        </div>

        {isCommunityTab && !communityReady ? (
          <CommunityNotice status={status} error={error} />
        ) : (
          <>
            {isCommunityTab && loadedTotal > loadedCount && (
              <p className="mb-3 border-l-2 border-amber pl-3 text-xs text-ink-2">
                社区记录共 {loadedTotal} 条，本页已加载最近的 {loadedCount} 条，筛选与统计仅基于已加载部分。
              </p>
            )}
            {groups[tab].length === 0 ? (
              <div className="border-y border-rule py-8 text-sm text-ink-2">
                {EMPTY_TEXT[tab]}
                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="ml-2 cursor-pointer text-seal underline-offset-4 hover:underline"
                  >
                    清除全部条件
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
                unit={groupBy === "none" ? TAB_META[tab].rowUnit : groupUnit}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
