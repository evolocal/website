"use client";

import { Fragment, useState } from "react";

import {
  HardwareBlock,
  LatencyBlock,
  PassRateBlock,
  ResourceBlock,
  SpeedBlock,
  TrailingBlock,
} from "@/components/site/benchmarks-cells";
import { MobileCards } from "@/components/site/benchmarks-mobile";
import { OsScoreCell } from "@/components/site/os-ops-scores";
import {
  ExpandToggle,
  GroupHeading,
  RowIdentity,
  SortHeader,
  formatRank,
  getColumnLabels,
  hiddenCount,
  isDimensionGroup,
  rankClass,
  rankFor,
  visibleRows,
  type ResolvedGroupBy,
} from "@/components/site/benchmarks-table-parts";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { UNLABELED_QUANT } from "@/modules/community/benchmark-dimensions";
import {
  modelLabel,
  type BenchmarkGroup,
  type BenchmarkSort,
  type BenchmarkTab,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import { OS_OPS_PLATFORMS, OS_OPS_SUITE, hasOsOpsScores } from "@/modules/community/os-ops";

export const BENCHMARK_PAGE_SIZE = 20;

export interface BenchmarkTableProps {
  kind: BenchmarkTab;
  groups: BenchmarkGroup[];
  groupBy: ResolvedGroupBy;
  showRank: boolean;
  sort: BenchmarkSort;
  onSort: (key: SortKey) => void;
  suite?: string;
  activeMatchKey?: string | null;
  unit?: string;
  locale?: Locale;
}

function DesktopTable({
  kind,
  groups,
  groupBy,
  showRank,
  sort,
  onSort,
  osOpsMode,
  activeMatchKey,
  expanded,
  onToggle,
  locale,
}: Omit<BenchmarkTableProps, "unit" | "locale" | "suite"> & {
  osOpsMode: boolean;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  locale: Locale;
}) {
  const messages = getBenchmarksMessages(locale);
  const t = messages.table;
  const labels = getColumnLabels(kind, locale);
  const rankColumn = showRank || groupBy === "hardware";
  const dimension = isDimensionGroup(groupBy);
  const columnCount = (rankColumn ? 1 : 0) + (osOpsMode ? 10 : 7);
  return (
    <ScrollArea axis="x" stickyHorizontal className="hidden @min-[64rem]:block">
      <table className="w-full border-collapse border-y border-ink text-left text-sm">
        <thead>
          <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.12em] text-ink-3">
            {rankColumn && <th className="w-10 whitespace-nowrap py-inset-row-y pl-1 pr-3 font-normal">#</th>}
            <th className={`whitespace-nowrap py-inset-row-y pr-4 font-normal ${rankColumn ? "" : "pl-1"}`}>
              {t.modelAuthor}
            </th>
            <th className="whitespace-nowrap py-inset-row-y pr-4 font-normal">{t.hardwareEngine}</th>
            <SortHeader label={labels.pass} sortKey="pass_rate" sort={sort} onSort={onSort} className="w-32 pr-4" />
            {osOpsMode &&
              OS_OPS_PLATFORMS.map((platform) => (
                <SortHeader
                  key={platform.key}
                  label={platform.label}
                  sortKey={platform.key}
                  sort={sort}
                  onSort={onSort}
                  className="w-28 pr-4"
                />
              ))}
            <SortHeader label={labels.speed} sortKey="speed" sort={sort} onSort={onSort} className="w-28 pr-4" />
            <SortHeader label={labels.memory} sortKey="memory" sort={sort} onSort={onSort} className="w-28 pr-4" />
            <SortHeader label={labels.latency} sortKey="latency" sort={sort} onSort={onSort} className="w-28 pr-4" />
            <SortHeader
              label={labels.trailing}
              sortKey="date"
              sort={sort}
              onSort={onSort}
              className={kind === "submissions" ? "w-44 pr-1" : "w-28 pr-1"}
            />
          </tr>
        </thead>
        <tbody>
          {groups.map((group, groupIdx) => {
            const open = expanded.has(group.key);
            const hidden = hiddenCount(group, groupBy);
            const rows = visibleRows(group, open, groupBy);
            const groupLabel =
              groupBy === "quant" && group.key === UNLABELED_QUANT
                ? messages.toolbar.unlabeledQuant
                : (group.label ?? modelLabel(group.lead));
            return (
              <Fragment key={group.key}>
                {dimension && (
                  <tr
                    data-sb-group-heading={groupLabel}
                    className="border-b border-rule bg-seal-tint/20"
                  >
                    <td colSpan={columnCount} className="px-inset-micro-tight-x py-inset-row-y">
                      <GroupHeading group={group} groupBy={groupBy} locale={locale} />
                    </td>
                  </tr>
                )}
                {rows.map((row, rowIdx) => {
                  const rank = rankFor(groupBy, showRank, groupIdx, rowIdx);
                  const isLast = rowIdx === rows.length - 1;
                  const sameModel = groupBy === "model" && rowIdx > 0;
                  return (
                    <tr
                      key={row.key}
                      data-sb-match-row={row.key}
                      data-sb-match-active={activeMatchKey === row.key ? "true" : undefined}
                      data-sb-row-group={modelLabel(row)}
                      className={`border-b border-rule transition-colors duration-150 last:border-b-0 hover:bg-seal-tint/30 ${
                        sameModel ? "bg-seal-tint/10" : ""
                      }`}
                    >
                      {rankColumn && (
                        <td
                          className={`whitespace-nowrap py-inset-nested pl-1 pr-3 align-top font-mono text-xs tabular-nums ${
                            rank !== null ? rankClass(rank) : ""
                          }`}
                        >
                          {rank !== null ? formatRank(rank) : ""}
                        </td>
                      )}
                      <td className={`min-w-[220px] py-inset-nested pr-4 align-top ${rankColumn ? "" : "pl-1"}`}>
                        {sameModel ? (
                          <span className="pl-4 font-mono text-[11px] text-ink-3">{t.sameModel}</span>
                        ) : (
                          <RowIdentity row={row} locale={locale} />
                        )}
                        {isLast && hidden > 0 && (
                          <ExpandToggle
                            count={hidden}
                            expanded={open}
                            groupBy={groupBy}
                            onToggle={() => onToggle(group.key)}
                            locale={locale}
                          />
                        )}
                      </td>
                      <td className="min-w-[180px] py-inset-nested pr-4 align-top">
                        <HardwareBlock row={row} showSuiteTag={!osOpsMode} locale={locale} />
                      </td>
                      <td
                        className={`${
                          !osOpsMode && hasOsOpsScores(row.categoryScores) ? "min-w-44" : "w-32"
                        } py-inset-nested pr-4 align-top`}
                      >
                        <PassRateBlock row={row} showOsBreakdown={!osOpsMode} />
                      </td>
                      {osOpsMode &&
                        OS_OPS_PLATFORMS.map((platform) => (
                          <td
                            key={platform.key}
                            className="w-28 whitespace-nowrap py-inset-nested pr-4 align-top"
                          >
                            <OsScoreCell score={row.categoryScores?.[platform.key]} />
                          </td>
                        ))}
                      <td className="w-28 whitespace-nowrap py-inset-nested pr-4 align-top">
                        <SpeedBlock row={row} />
                      </td>
                      <td className="w-28 whitespace-nowrap py-inset-nested pr-4 align-top">
                        <ResourceBlock row={row} locale={locale} />
                      </td>
                      <td className="w-28 whitespace-nowrap py-inset-nested pr-4 align-top">
                        <LatencyBlock row={row} />
                      </td>
                      <td className="whitespace-nowrap py-inset-nested pr-1 align-top">
                        <TrailingBlock row={row} kind={kind} locale={locale} />
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </ScrollArea>
  );
}

export function BenchmarkTable({
  kind,
  groups,
  groupBy,
  showRank,
  sort,
  onSort,
  suite,
  activeMatchKey,
  unit,
  locale: explicitLocale,
}: BenchmarkTableProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale).table;
  const osOpsMode = suite === OS_OPS_SUITE;
  const [visible, setVisible] = useState(BENCHMARK_PAGE_SIZE);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const onToggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const shown = groups.slice(0, visible);
  const remaining = groups.length - shown.length;
  const nextBatch = Math.min(BENCHMARK_PAGE_SIZE, remaining);

  return (
    <div className="@container">
      <DesktopTable
        kind={kind}
        groups={shown}
        groupBy={groupBy}
        showRank={showRank}
        sort={sort}
        onSort={onSort}
        osOpsMode={osOpsMode}
        activeMatchKey={activeMatchKey}
        expanded={expanded}
        onToggle={onToggle}
        locale={locale}
      />
      <MobileCards
        kind={kind}
        groups={shown}
        groupBy={groupBy}
        showRank={showRank}
        osOpsMode={osOpsMode}
        activeMatchKey={activeMatchKey}
        expanded={expanded}
        onToggle={onToggle}
        locale={locale}
      />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-xs text-ink-3">
          {unit
            ? t.shownWithUnit(shown.length, groups.length, unit)
            : t.shown(shown.length, groups.length, kind, groupBy)}
        </span>
        {remaining > 0 && (
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setVisible((v) => v + BENCHMARK_PAGE_SIZE)}>
              {unit ? t.showMoreWithUnit(nextBatch, unit) : t.showMore(nextBatch, kind, groupBy)}
            </Button>
            {remaining > BENCHMARK_PAGE_SIZE && (
              <Button size="sm" variant="ghost" onClick={() => setVisible(groups.length)}>
                {t.showAll}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
