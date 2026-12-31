"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useMemo, useState } from "react";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { handleInteractiveRowKeyDown } from "@/components/site/benchmarks-track-table-cells";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import { modelLabel, type SortDir } from "@/modules/community/benchmark-rows";
import {
  BENCHMARK_TRACK_SPECS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import type { RankedTrackEntry } from "@/modules/community/benchmark-unified";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { clampPage, totalPages } from "@/modules/content/filters";

interface BenchmarksMatrixPagingProps {
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
}

interface BenchmarksMatrixExtraProps {
  onPageSizeChange?: (pageSize: number) => void;
  syncing?: boolean;
  locale?: Locale;
}

interface BenchmarksMatrixViewProps
  extends BenchmarksMatrixPagingProps,
    BenchmarksMatrixExtraProps {
  track: ScoredTrackSlug;
  entries: readonly RankedTrackEntry[];
  onSelectEntry: (entry: RankedTrackEntry) => void;
}

interface MatrixSortState {
  key: string;
  dir: SortDir;
}

function matrixMetricValue(entry: RankedTrackEntry, key: string): number | null {
  if (key === "overall") return entry.row.passRate;
  const val = entry.row.categoryScores?.[key]?.passRate;
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function compareNullableDesc(
  a: number | null,
  b: number | null,
  dir: SortDir,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (Math.abs(a - b) < 1e-9) return 0;
  return a < b ? (dir === "asc" ? -1 : 1) : (dir === "asc" ? 1 : -1);
}

export function BenchmarksMatrixView({
  track,
  entries,
  onSelectEntry,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  syncing = false,
  locale = DEFAULT_LOCALE,
}: BenchmarksMatrixViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.matrix;
  const catLabels = getBenchmarksMessages(locale).rowDetail.categoryLabels;
  const subKeys = BENCHMARK_TRACK_SPECS[track].subScoreKeys;
  const [matrixSort, setMatrixSort] = useState<MatrixSortState | null>(null);
  const [localPage, setLocalPage] = useState(1);
  const [localPageSize, setLocalPageSize] = useState(DEFAULT_LIST_PAGE_SIZE);

  const activePage = page ?? localPage;
  const activePageSize = pageSize ?? localPageSize;
  const changePage = onPageChange ?? setLocalPage;
  const changePageSize = onPageSizeChange ?? ((next: number) => {
    setLocalPageSize(next);
    setLocalPage(1);
  });

  const scoredEntries = useMemo(
    () =>
      entries.filter((entry) =>
        subKeys.some((key) => entry.row.categoryScores?.[key] !== undefined),
      ),
    [entries, subKeys],
  );

  const sortedEntries = useMemo(() => {
    if (!matrixSort) return scoredEntries;
    return [...scoredEntries].sort(
      (a, b) =>
        compareNullableDesc(
          matrixMetricValue(a, matrixSort.key),
          matrixMetricValue(b, matrixSort.key),
          matrixSort.dir,
        ) ||
        compareNullableDesc(a.row.passRate, b.row.passRate, "desc") ||
        a.row.key.localeCompare(b.row.key),
    );
  }, [scoredEntries, matrixSort]);

  if (subKeys.length === 0 || scoredEntries.length === 0) {
    return (
      <div className="border-y border-rule py-8 font-mono text-xs text-ink-3">{t.empty}</div>
    );
  }

  const maxByCol = new Map<string, number>();
  for (const key of subKeys) {
    let best = -1;
    for (const entry of scoredEntries) {
      const rate = entry.row.categoryScores?.[key]?.passRate;
      if (rate !== undefined && rate > best) best = rate;
    }
    if (best >= 0) maxByCol.set(key, best);
  }

  const pages = totalPages(sortedEntries.length, activePageSize);
  const safePage = clampPage(activePage, sortedEntries.length, activePageSize);
  const start = (safePage - 1) * activePageSize;
  const shown = sortedEntries.slice(start, start + activePageSize);

  const toggleSort = (key: string) => {
    setMatrixSort((prev) =>
      prev && prev.key === key
        ? { key, dir: prev.dir === "desc" ? "asc" : "desc" }
        : { key, dir: "desc" },
    );
    changePage(1);
  };

  const sortIcon = (key: string) => {
    const active = matrixSort?.key === key;
    const Icon = active && matrixSort.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <Icon
        aria-hidden="true"
        className={cn("h-3 w-3 shrink-0", active ? "opacity-100" : "opacity-0")}
        strokeWidth={1.5}
      />
    );
  };

  return (
    <section data-subscore-matrix={track} className="@container space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="token-label text-ink-3">{t.kicker}</p>
          <p className="mt-1 text-xs text-ink-2">{t.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 @min-[60rem]:hidden">
          <select
            aria-label={hub.controls.sortSelectAria}
            value={matrixSort?.key ?? "overall"}
            onChange={(event) => {
              setMatrixSort({ key: event.target.value, dir: "desc" });
              changePage(1);
            }}
            className="min-h-11 cursor-pointer border border-rule-strong bg-paper px-3 font-mono text-xs text-ink"
          >
            <option value="overall">{t.overallCol}</option>
            {subKeys.map((key) => (
              <option key={key} value={key}>
                {catLabels[key] ?? key}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={hub.controls.sortDirToggleAria(matrixSort?.dir ?? "desc")}
            onClick={() =>
              setMatrixSort((prev) => ({
                key: prev?.key ?? "overall",
                dir: prev?.dir === "asc" ? "desc" : "asc",
              }))
            }
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center border border-rule-strong bg-paper px-2 font-mono text-xs text-ink hover:border-ink"
          >
            {matrixSort?.dir === "asc" ? (
              <ArrowUp size={13} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ArrowDown size={13} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <ScrollArea axis="x" stickyHorizontal className="hidden @min-[60rem]:block">
        <table className="w-full border-collapse border-y border-ink text-start text-sm">
          <thead>
            <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.06em] text-ink-3">
              <th className="w-10 py-inset-row-y ps-1 pe-2 text-end font-normal">#</th>
              <th className="min-w-[200px] py-inset-row-y pe-4 text-start font-normal">
                {hub.table.model}
              </th>
              <th
                aria-sort={
                  matrixSort?.key === "overall"
                    ? matrixSort.dir === "asc"
                      ? "ascending"
                      : "descending"
                    : "none"
                }
                className="w-24 py-inset-row-y pe-3 text-end font-normal"
              >
                <button
                  type="button"
                  onClick={() => toggleSort("overall")}
                  className={cn(
                    "inline-flex cursor-pointer items-center justify-end gap-1 hover:text-ink",
                    matrixSort?.key === "overall" && "text-ink",
                  )}
                >
                  {sortIcon("overall")}
                  <span>{t.overallCol}</span>
                </button>
              </th>
              {subKeys.map((key) => (
                <th
                  key={key}
                  aria-sort={
                    matrixSort?.key === key
                      ? matrixSort.dir === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="w-24 py-inset-row-y pe-3 text-end font-normal whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(key)}
                    className={cn(
                      "inline-flex cursor-pointer items-center justify-end gap-1 hover:text-ink",
                      matrixSort?.key === key && "text-ink",
                    )}
                  >
                    {sortIcon(key)}
                    <span>{catLabels[key] ?? key}</span>
                  </button>
                </th>
              ))}
              <th className="min-w-[160px] py-inset-row-y pe-1 text-start font-normal">
                {hub.table.environment}
              </th>
            </tr>
          </thead>
          <tbody className={cn(syncing && "opacity-60 transition-opacity")}>
            {shown.map((entry, idx) => {
              const { row } = entry;
              const displayRank = matrixSort ? start + idx + 1 : entry.rank;
              return (
                <tr
                  key={row.key}
                  data-track-row={row.key}
                  tabIndex={0}
                  onClick={() => onSelectEntry(entry)}
                  onKeyDown={(event) => handleInteractiveRowKeyDown(event, entry, onSelectEntry)}
                  className="cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
                >
                  <td
                    className={cn(
                      "py-3 ps-1 pe-2 text-end align-middle font-mono text-xs tabular-nums",
                      displayRank <= 3 ? "text-seal" : "text-ink-3",
                    )}
                  >
                    {String(displayRank).padStart(2, "0")}
                  </td>
                  <td className="py-3 pe-4 align-middle">
                    <div className="truncate text-sm leading-5 text-ink">{modelLabel(row)}</div>
                    <div className="mt-1 font-mono text-[11px] leading-4 text-ink-3">
                      {row.meta?.quantization || row.artifactId}
                    </div>
                  </td>
                  <td className="py-3 pe-3 text-end align-middle font-mono text-sm tabular-nums text-ink">
                    {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                  </td>
                  {subKeys.map((key) => {
                    const score = row.categoryScores?.[key];
                    const best = maxByCol.get(key);
                    const isTop =
                      score !== undefined &&
                      best !== undefined &&
                      Math.abs(score.passRate - best) < 1e-6;
                    return (
                      <td key={key} className="py-3 pe-3 text-end align-middle font-mono text-xs tabular-nums">
                        {score ? (
                          <span
                            className={cn(
                              "inline-flex h-6 min-w-[60px] items-center justify-center border px-2 py-0 leading-4",
                              isTop
                                ? "border-seal bg-surface-selected text-seal"
                                : "border-transparent text-ink-2",
                            )}
                          >
                            <span className="optical-trim">{(score.passRate * 100).toFixed(1)}%</span>
                          </span>
                        ) : (
                          <span className="text-ink-3">—</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="py-3 pe-1 align-middle font-mono text-xs text-ink-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <span>{formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}</span>
                        <span aria-hidden="true" className="text-ink-3">·</span>
                        <EngineInline engine={row.engine} />
                      </span>
                      <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollArea>

      <ul
        className={cn(
          "divide-y divide-rule border-y border-ink @min-[60rem]:hidden",
          syncing && "opacity-60 transition-opacity",
        )}
      >
        {shown.map((entry, idx) => {
          const { row } = entry;
          const displayRank = matrixSort ? start + idx + 1 : entry.rank;
          return (
            <li
              key={row.key}
              data-track-row={row.key}
              tabIndex={0}
              onClick={() => onSelectEntry(entry)}
              onKeyDown={(event) => handleInteractiveRowKeyDown(event, entry, onSelectEntry)}
              className="cursor-pointer space-y-2 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className={cn("font-mono text-xs tabular-nums", displayRank <= 3 ? "text-seal" : "text-ink-3")}>
                      {String(displayRank).padStart(2, "0")}
                    </span>
                    <span className="truncate text-sm text-ink">{modelLabel(row)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-3">
                    <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
                      <span className="truncate">
                        {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}
                      </span>
                      <span aria-hidden="true" className="text-ink-3">·</span>
                      <EngineInline engine={row.engine} />
                    </span>
                    <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                  </div>
                </div>
                <span className="shrink-0 font-mono text-sm tabular-nums text-ink">
                  {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums sm:grid-cols-3">
                {subKeys.map((key) => {
                  const score = row.categoryScores?.[key];
                  const best = maxByCol.get(key);
                  const isTop =
                    score !== undefined &&
                    best !== undefined &&
                    Math.abs(score.passRate - best) < 1e-6;
                  return (
                    <div
                      key={key}
                      className={cn(
                        "flex items-center justify-between gap-2 border px-2 py-1",
                        isTop ? "border-seal bg-surface-selected text-seal" : "border-rule text-ink-2",
                      )}
                    >
                      <dt className="truncate text-[11px] text-ink-3">{catLabels[key] ?? key}</dt>
                      <dd>{score ? `${(score.passRate * 100).toFixed(1)}%` : "—"}</dd>
                    </div>
                  );
                })}
              </dl>
            </li>
          );
        })}
      </ul>

      <Pagination
        page={safePage}
        totalPages={pages}
        total={sortedEntries.length}
        pageSize={activePageSize}
        pageSizeOptions={ALLOWED_PAGE_SIZES}
        onPageChange={changePage}
        onPageSizeChange={changePageSize}
        busy={syncing}
        locale={locale}
      />
    </section>
  );
}
