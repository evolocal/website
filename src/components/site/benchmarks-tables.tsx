"use client";

import { ChevronDown } from "lucide-react";
import { Fragment, useId, useState } from "react";

import {
  HardwareBlock,
  LatencyBlock,
  PassRateBlock,
  ResourceBlock,
  SpeedBlock,
  TrailingBlock,
} from "@/components/site/benchmarks-cells";
import { MobileCards } from "@/components/site/benchmarks-mobile";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { OsScoreCell } from "@/components/site/os-ops-scores";
import {
  ExpandToggle,
  GroupHeading,
  RowIdentity,
  SortHeader,
  formatGroupHeadingLabel,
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
import {
  modelLabel,
  type BenchmarkGroup,
  type BenchmarkSort,
  type BenchmarkTab,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import { OS_OPS_PLATFORMS, OS_OPS_SUITE } from "@/modules/community/os-ops";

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
  initialOpenDetails?: readonly string[];
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("a, button, input, summary, select, textarea, label") !== null;
}

function hasTextSelection(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.getSelection?.()?.toString().trim());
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
  openDetails,
  onToggleDetail,
  tableId,
  locale,
}: Omit<BenchmarkTableProps, "unit" | "locale" | "suite" | "initialOpenDetails"> & {
  osOpsMode: boolean;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  openDetails: Set<string>;
  onToggleDetail: (key: string) => void;
  tableId: string;
  locale: Locale;
}) {
  const messages = getBenchmarksMessages(locale);
  const t = messages.table;
  const labels = getColumnLabels(kind, locale);
  const rankColumn = showRank || groupBy === "hardware";
  const dimension = isDimensionGroup(groupBy);
  const columnCount = (rankColumn ? 1 : 0) + (osOpsMode ? 11 : 8);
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
              className={kind === "submissions" ? "w-44 pr-4" : "w-28 pr-4"}
            />
            <th className="w-20 whitespace-nowrap py-inset-row-y pl-2 pr-1 text-right font-normal">
              <span className="sr-only">{t.detailsColumn}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group, groupIdx) => {
            const open = expanded.has(group.key);
            const hidden = hiddenCount(group, groupBy);
            const rows = visibleRows(group, open, groupBy);
            const groupLabel = formatGroupHeadingLabel(group, groupBy, locale);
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
                  const detailOpen = openDetails.has(row.key);
                  const detailId = `${tableId}-d-${groupIdx}-${rowIdx}`;
                  return (
                    <Fragment key={row.key}>
                      <tr
                        data-sb-match-row={row.key}
                        data-sb-match-active={activeMatchKey === row.key ? "true" : undefined}
                        data-sb-row-group={modelLabel(row)}
                        data-detail-open={detailOpen ? "true" : undefined}
                        onClick={(event) => {
                          if (isInteractiveTarget(event.target) || hasTextSelection()) return;
                          onToggleDetail(row.key);
                        }}
                        className={`cursor-pointer border-b border-rule transition-colors duration-150 last:border-b-0 hover:bg-seal-tint/30 ${
                          detailOpen ? "bg-seal-tint/20" : sameModel ? "bg-seal-tint/10" : ""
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
                        <td className="w-32 py-inset-nested pr-4 align-top">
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
                        <td className="whitespace-nowrap py-inset-nested pr-4 align-top">
                          <TrailingBlock row={row} kind={kind} locale={locale} />
                        </td>
                        <td className="w-20 whitespace-nowrap py-inset-nested pl-2 pr-1 text-right align-top">
                          <button
                            type="button"
                            aria-expanded={detailOpen}
                            aria-controls={detailOpen ? detailId : undefined}
                            aria-label={t.detailsToggleAria(detailOpen, modelLabel(row))}
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleDetail(row.key);
                            }}
                            className={`inline-flex cursor-pointer items-center gap-rel-atomic border px-inset-micro-x py-inset-micro-y font-mono text-[11px] leading-none transition-colors duration-150 ${
                              detailOpen
                                ? "border-seal bg-seal-tint/60 text-seal"
                                : "border-rule text-ink-3 hover:border-seal hover:text-seal"
                            }`}
                          >
                            <span>{detailOpen ? t.hideDetails : t.showDetails}</span>
                            <ChevronDown
                              aria-hidden="true"
                              size={14}
                              strokeWidth={1.5}
                              className={`shrink-0 transition-transform duration-150 ${detailOpen ? "rotate-180" : ""}`}
                            />
                          </button>
                        </td>
                      </tr>
                      {detailOpen && (
                        <tr
                          id={detailId}
                          className="border-b border-rule bg-seal-tint/10 last:border-b-0"
                        >
                          <td colSpan={columnCount} className="px-4 py-4">
                            <BenchmarkRowDetail row={row} kind={kind} locale={locale} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
  initialOpenDetails,
}: BenchmarkTableProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale).table;
  const osOpsMode = suite === OS_OPS_SUITE;
  const tableId = useId();
  const [visible, setVisible] = useState(BENCHMARK_PAGE_SIZE);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [openDetails, setOpenDetails] = useState<Set<string>>(
    () => new Set(initialOpenDetails ?? []),
  );

  const onToggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const onToggleDetail = (key: string) =>
    setOpenDetails((prev) => {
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
        openDetails={openDetails}
        onToggleDetail={onToggleDetail}
        tableId={tableId}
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
        openDetails={openDetails}
        onToggleDetail={onToggleDetail}
        tableId={tableId}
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
