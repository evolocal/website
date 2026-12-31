"use client";

import { ArrowDown, ArrowUp, Search } from "lucide-react";
import Link from "next/link";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { SortHeader } from "@/components/site/benchmarks-table-parts";
import { handleInteractiveRowKeyDown } from "@/components/site/benchmarks-track-table-cells";
import { Input } from "@/components/ui/forms";
import { ListEmptyState } from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  ASCENDING_FIRST,
  type BenchmarkSort,
  type SortDir,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";
import { ALLOWED_PAGE_SIZES } from "@/modules/content/contracts";
import { clampPage, totalPages } from "@/modules/content/filters";

export const MODEL_SORT_KEYS = ["pass_rate", "speed", "memory"] as const;
export type ModelSortKey = (typeof MODEL_SORT_KEYS)[number];

export function defaultDirForModelSort(key: ModelSortKey): SortDir {
  return ASCENDING_FIRST.has(key) ? "asc" : "desc";
}

export interface ModelPickerEntry {
  id: string;
  title: string;
  quantization: string;
  publisher: string;
  count: number;
}

interface ModelPickerDataProps {
  allCount: number;
  filtered: readonly ModelPickerEntry[];
  query: string;
  onQueryChange: (q: string) => void;
  onResetQuery: () => void;
}

interface ModelPickerPagingProps {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  syncing?: boolean;
  locale: Locale;
}

export function BenchmarksModelPicker({
  allCount,
  filtered,
  query,
  onQueryChange,
  onResetQuery,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  syncing = false,
  locale,
}: ModelPickerDataProps & ModelPickerPagingProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.modelPage;
  const pages = totalPages(filtered.length, pageSize);
  const safePage = clampPage(page, filtered.length, pageSize);
  const start = (safePage - 1) * pageSize;
  const shown = filtered.slice(start, start + pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-rule-strong py-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-md">
          <Search
            aria-hidden="true"
            size={14}
            strokeWidth={1.5}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
          />
          <Input
            controlSize="sm"
            type="search"
            aria-label={t.searchModelsAria}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t.searchModelsPlaceholder}
            className="h-9 max-sm:min-h-11 border-rule-strong ps-8 pe-3"
          />
        </div>
        <span className="font-mono text-xs tabular-nums text-ink-3">
          {t.modelCountSummary(filtered.length, allCount)}
        </span>
      </div>

      {filtered.length === 0 ? (
        <ListEmptyState
          kind={allCount > 0 ? "no-match" : "empty"}
          message={allCount > 0 ? t.noModelsMatch : t.noModelsYet}
          onReset={allCount > 0 ? onResetQuery : undefined}
          resetLabel={hub.controls.resetAll}
          locale={locale}
        />
      ) : (
        <>
          <div
            className={cn(
              "grid grid-cols-1 gap-px border border-rule-strong bg-rule sm:grid-cols-2 lg:grid-cols-3",
              syncing && "opacity-60 transition-opacity",
            )}
          >
            {shown.map((item) => (
              <Link
                key={item.id}
                href={asRoute(
                  `${localizePath("/benchmarks/models", locale)}?id=${encodeURIComponent(item.id)}`,
                )}
                className="flex min-h-14 items-center justify-between gap-2 bg-paper p-4 no-underline transition-colors hover:bg-surface-hover"
              >
                <div className="min-w-0">
                  <span className="block truncate text-sm text-ink">{item.title}</span>
                  {(item.quantization || item.publisher) && (
                    <span className="mt-1 block truncate font-mono text-[11px] text-ink-3">
                      {[item.publisher, item.quantization].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono text-xs text-seal">
                  {t.runsCovered(item.count)}
                </span>
              </Link>
            ))}
          </div>

          <Pagination
            page={safePage}
            totalPages={pages}
            total={filtered.length}
            pageSize={pageSize}
            pageSizeOptions={ALLOWED_PAGE_SIZES}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            busy={syncing}
            locale={locale}
          />
        </>
      )}
    </div>
  );
}

interface ModelRunsDataProps {
  rows: readonly UnifiedBenchmarkRow[];
  sortKey: ModelSortKey;
  sortDir: SortDir;
  onSort: (key: ModelSortKey) => void;
  onToggleDir: () => void;
}

interface ModelRunsPagingProps {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

interface ModelRunsSelectionProps {
  activeRunKey: string | null;
  onSelectRun: (key: string) => void;
  comparedKeys: readonly string[];
  onToggleCompare: (key: string) => void;
}

interface ModelRunsDisplayProps {
  syncing?: boolean;
  onResetTrack?: () => void;
  locale: Locale;
}

export function BenchmarksModelRuns({
  rows,
  sortKey,
  sortDir,
  onSort,
  onToggleDir,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  activeRunKey,
  onSelectRun,
  comparedKeys,
  onToggleCompare,
  syncing = false,
  onResetTrack,
  locale,
}: ModelRunsDataProps & ModelRunsPagingProps & ModelRunsSelectionProps & ModelRunsDisplayProps) {
  const hub = getBenchmarksHubMessages(locale);
  const sortLabels = getBenchmarksMessages(locale).toolbar.sortLabels;

  if (rows.length === 0) {
    return (
      <ListEmptyState
        kind={onResetTrack ? "no-match" : "empty"}
        message={hub.modelPage.emptyTrackRuns}
        onReset={onResetTrack}
        resetLabel={hub.hardwarePage.trackFilterAll}
        locale={locale}
      />
    );
  }

  const pages = totalPages(rows.length, pageSize);
  const safePage = clampPage(page, rows.length, pageSize);
  const start = (safePage - 1) * pageSize;
  const shown = rows.slice(start, start + pageSize);
  const sortObj: BenchmarkSort = { key: sortKey, dir: sortDir };

  const handleSortHeader = (key: SortKey) => {
    const matched = MODEL_SORT_KEYS.find((k) => k === key);
    if (matched) onSort(matched);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 md:hidden">
        <span className="font-mono text-xs text-ink-3">
          {getBenchmarksMessages(locale).toolbar.sortLabel}
        </span>
        <select
          aria-label={hub.controls.sortSelectAria}
          value={sortKey}
          onChange={(event) => {
            const matched = MODEL_SORT_KEYS.find((k) => k === event.target.value);
            if (matched) onSort(matched);
          }}
          className="min-h-11 flex-1 cursor-pointer border border-rule-strong bg-paper px-3 font-mono text-xs text-ink"
        >
          {MODEL_SORT_KEYS.map((key) => (
            <option key={key} value={key}>
              {sortLabels[key]}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label={hub.controls.sortDirToggleAria(sortDir)}
          onClick={onToggleDir}
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 border border-rule-strong bg-paper px-3 font-mono text-xs text-ink hover:border-ink"
        >
          {sortDir === "asc" ? (
            <ArrowUp size={13} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <ArrowDown size={13} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span>{sortDir === "asc" ? hub.controls.sortAscShort : hub.controls.sortDescShort}</span>
        </button>
      </div>

      <ScrollArea axis="x" stickyHorizontal className="hidden md:block">
        <table className="w-full border-collapse border-y border-ink text-start text-sm">
          <thead>
            <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.08em] text-ink-3">
              <th className="py-inset-row-y ps-1 pe-4 text-start font-normal">
                {hub.compare.rows.track}
              </th>
              <th className="py-inset-row-y pe-4 text-start font-normal">
                {hub.compare.rows.hardware}
              </th>
              <th className="py-inset-row-y pe-4 text-start font-normal">
                {hub.compare.rows.engine}
              </th>
              <SortHeader label={hub.table.passRate} sortKey="pass_rate" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <SortHeader label={hub.table.speed} sortKey="speed" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <SortHeader label={hub.table.memory} sortKey="memory" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <th className="py-inset-row-y pe-1 text-end font-normal">{hub.table.actions}</th>
            </tr>
          </thead>
          <tbody className={cn(syncing && "opacity-60 transition-opacity")}>
            {shown.map((row) => {
              const isCompared = comparedKeys.includes(row.key);
              const isSelected = activeRunKey === row.key;
              const mem = row.peakGpuMemBytes ?? row.peakMemBytes;
              return (
                <tr
                  key={row.key}
                  tabIndex={0}
                  onClick={() => onSelectRun(row.key)}
                  onKeyDown={(event) => handleInteractiveRowKeyDown(event, row.key, onSelectRun)}
                  className={cn(
                    "cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
                    isSelected && "bg-surface-selected",
                  )}
                >
                  <td className="py-3 ps-1 pe-4 align-middle font-mono text-xs text-ink-2">
                    {hub.scoredTrackNames[row.track]}
                  </td>
                  <td className="py-3 pe-4 align-middle text-sm text-ink">
                    {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}
                  </td>
                  <td className="py-3 pe-4 align-middle font-mono text-xs text-ink-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <EngineInline engine={row.engine} />
                        <span>/ {row.backend}</span>
                      </span>
                      <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                    </div>
                  </td>
                  <td className="py-3 pe-4 text-end align-middle font-mono text-sm tabular-nums text-ink">
                    {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                  </td>
                  <td className="py-3 pe-4 text-end align-middle font-mono text-sm tabular-nums text-ink">
                    {row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}
                  </td>
                  <td className="py-3 pe-4 text-end align-middle font-mono text-xs tabular-nums text-ink-2">
                    {mem !== null ? formatBytes(mem) : "—"}
                  </td>
                  <td
                    className="py-3 pe-1 text-end align-middle"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <button
                      type="button"
                      aria-pressed={isCompared}
                      onClick={() => onToggleCompare(row.key)}
                      className={cn(
                        "inline-flex h-7 max-sm:min-h-11 cursor-pointer items-center justify-center border px-2 font-mono text-[11px] leading-4 whitespace-nowrap",
                        isCompared
                          ? "border-seal bg-surface-selected text-seal"
                          : "border-rule-strong text-ink-2 hover:border-ink",
                      )}
                    >
                      <span className="optical-trim">
                        {isCompared ? hub.table.addedCompare : hub.table.addCompare}
                      </span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollArea>

      <ul
        className={cn(
          "divide-y divide-rule border-y border-ink md:hidden",
          syncing && "opacity-60 transition-opacity",
        )}
      >
        {shown.map((row) => {
          const isCompared = comparedKeys.includes(row.key);
          const isSelected = activeRunKey === row.key;
          const mem = row.peakGpuMemBytes ?? row.peakMemBytes;
          return (
            <li
              key={row.key}
              tabIndex={0}
              onClick={() => onSelectRun(row.key)}
              onKeyDown={(event) => handleInteractiveRowKeyDown(event, row.key, onSelectRun)}
              className={cn(
                "cursor-pointer space-y-2 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
                isSelected && "bg-surface-selected px-2",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">
                    {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-3">
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <span>{hub.scoredTrackNames[row.track]}</span>
                      <span aria-hidden="true">·</span>
                      <EngineInline engine={row.engine} />
                      <span>/ {row.backend}</span>
                    </span>
                    <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                  </div>
                </div>
                <span className="shrink-0 font-mono text-sm tabular-nums text-ink">
                  {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-2">
                <span className="tabular-nums">
                  {row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}
                  {mem !== null ? ` · ${formatBytes(mem)}` : ""}
                </span>
                <button
                  type="button"
                  aria-pressed={isCompared}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleCompare(row.key);
                  }}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center border px-3 text-[11px]",
                    isCompared
                      ? "border-seal bg-surface-selected text-seal"
                      : "border-rule-strong text-ink-2",
                  )}
                >
                  {isCompared ? hub.table.addedCompare : hub.table.addCompare}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <Pagination
        page={safePage}
        totalPages={pages}
        total={rows.length}
        pageSize={pageSize}
        pageSizeOptions={ALLOWED_PAGE_SIZES}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        busy={syncing}
        locale={locale}
      />
    </div>
  );
}
