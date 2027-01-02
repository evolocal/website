"use client";

import { ArrowDown, ArrowUp } from "lucide-react";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { SortHeader } from "@/components/site/benchmarks-table-parts";
import { handleInteractiveRowKeyDown } from "@/components/site/benchmarks-track-table-cells";
import { ListEmptyState } from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import type { HardwareProfileSummary } from "@/modules/community/benchmark-entities";
import {
  HARDWARE_SORT_KEYS,
  type HardwareSortKey,
} from "@/modules/community/benchmark-hardware-view-state";
import {
  ASCENDING_FIRST,
  modelLabel,
  type BenchmarkSort,
  type SortDir,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";
import { ALLOWED_PAGE_SIZES } from "@/modules/content/contracts";
import { clampPage, totalPages } from "@/modules/content/filters";

export { HARDWARE_SORT_KEYS, type HardwareSortKey };

export function HardwareShowdownCard({
  profile,
  onSelectRun,
  locale,
}: {
  profile: HardwareProfileSummary;
  onSelectRun: (key: string) => void;
  locale: Locale;
}) {
  const t = getBenchmarksHubMessages(locale).hardwarePage;
  if (profile.engineShowdown.length < 2 || !profile.engineShowdownModel) return null;
  const maxSpeed = profile.engineShowdown[0]?.speed ?? 1;

  return (
    <section
      data-engine-showdown="true"
      className="border border-rule-strong bg-paper p-4"
    >
      <p className="token-label text-ink-3">{t.showdownHeading}</p>
      <p className="mt-1 text-xs text-ink-2">
        {t.showdownSubtitle(
          profile.engineShowdownModel,
          formatHardwareDisplay(profile.key, profile.label, locale),
        )}
      </p>
      <div className="mt-3 space-y-2">
        {profile.engineShowdown.map((item) => {
          const widthPct = Math.max(
            8,
            Math.round((item.speed / Math.max(1e-6, maxSpeed)) * 100),
          );
          return (
            <button
              key={`${item.engine}-${item.backend}`}
              type="button"
              onClick={() => onSelectRun(item.row.key)}
              className="grid w-full max-sm:min-h-11 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-2 text-start font-mono text-xs hover:bg-surface-hover sm:grid-cols-[136px_minmax(0,1fr)_120px] sm:py-1"
            >
              <EngineInline engine={item.engine} tone={item.isFastest ? "seal" : "ink"} truncate className="sm:order-1" />
              <span className="text-end tabular-nums text-ink sm:order-3">
                {item.speed.toFixed(1)} tok/s
              </span>
              <span className="col-span-2 block h-3 border border-rule-strong bg-surface-subtle sm:order-2 sm:col-span-1">
                <span
                  className={cn("block h-full", item.isFastest ? "bg-seal" : "bg-ink-3/50")}
                  style={{ width: `${widthPct}%` }}
                />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

interface HardwareRunsDataProps {
  rows: readonly UnifiedBenchmarkRow[];
  sortKey: HardwareSortKey;
  sortDir: SortDir;
  onSort: (key: HardwareSortKey) => void;
  onToggleDir: () => void;
}

interface HardwareRunsPagingProps {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

interface HardwareRunsSelectionProps {
  activeRunKey: string | null;
  onSelectRun: (key: string) => void;
  comparedKeys: readonly string[];
  onToggleCompare: (key: string) => void;
}

interface HardwareRunsDisplayProps {
  syncing?: boolean;
  onResetTrack?: () => void;
  locale: Locale;
}

type BenchmarksHardwareRunsProps = HardwareRunsDataProps &
  HardwareRunsPagingProps &
  HardwareRunsSelectionProps &
  HardwareRunsDisplayProps;

export function BenchmarksHardwareRuns({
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
}: BenchmarksHardwareRunsProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.hardwarePage;
  const sortLabels = getBenchmarksMessages(locale).toolbar.sortLabels;

  if (rows.length === 0) {
    return (
      <ListEmptyState
        kind={onResetTrack ? "no-match" : "empty"}
        message={t.emptyTrackRuns}
        onReset={onResetTrack}
        resetLabel={t.trackFilterAll}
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
    const matched = HARDWARE_SORT_KEYS.find((k) => k === key);
    if (matched) onSort(matched);
  };

  const handleMobileSort = (raw: string) => {
    const matched = HARDWARE_SORT_KEYS.find((k) => k === raw);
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
          onChange={(event) => handleMobileSort(event.target.value)}
          className="min-h-11 flex-1 cursor-pointer border border-rule-strong bg-paper px-3 font-mono text-xs text-ink"
        >
          {HARDWARE_SORT_KEYS.map((key) => (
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
              <th className="w-10 py-inset-row-y ps-1 pe-2 text-end font-normal">#</th>
              <th className="py-inset-row-y pe-4 text-start font-normal">{hub.table.model}</th>
              <th className="py-inset-row-y pe-4 text-start font-normal">
                {hub.compare.rows.track}
              </th>
              <SortHeader label={hub.table.passRate} sortKey="pass_rate" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <SortHeader label={hub.table.speed} sortKey="speed" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <SortHeader label={hub.table.memory} sortKey="memory" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <th className="py-inset-row-y pe-4 text-start font-normal">
                {hub.compare.rows.engine}
              </th>
              <SortHeader label={t.colDate} sortKey="date" sort={sortObj} onSort={handleSortHeader} align="end" className="pe-4" />
              <th className="w-24 py-inset-row-y pe-1 text-end font-normal">
                {hub.table.actions}
              </th>
            </tr>
          </thead>
          <tbody className={cn(syncing && "opacity-60 transition-opacity")}>
            {shown.map((row, idx) => {
              const rank = start + idx + 1;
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
                  <td
                    className={cn(
                      "py-3 ps-1 pe-2 text-end align-middle font-mono text-xs tabular-nums",
                      rank <= 3 ? "text-seal" : "text-ink-3",
                    )}
                  >
                    {String(rank).padStart(2, "0")}
                  </td>
                  <td className="py-3 pe-4 align-middle">
                    <div className="text-sm leading-5 text-ink">{modelLabel(row)}</div>
                    <div className="font-mono text-[11px] leading-4 text-ink-3">
                      {row.meta?.quantization || row.artifactId}
                    </div>
                  </td>
                  <td className="py-3 pe-4 align-middle font-mono text-xs text-ink-2">
                    {hub.scoredTrackNames[row.track]}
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
                  <td className="py-3 pe-4 align-middle font-mono text-xs text-seal">
                    <div className="flex flex-wrap items-center gap-2">
                      <EngineInline engine={row.engine} />
                      <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                    </div>
                  </td>
                  <td className="py-3 pe-4 text-end align-middle font-mono text-xs whitespace-nowrap tabular-nums text-ink-3">
                    {row.date ? row.date.slice(0, 10) : "—"}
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
        {shown.map((row, idx) => {
          const rank = start + idx + 1;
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
                  <div className="flex items-baseline gap-2">
                    <span className={cn("font-mono text-xs tabular-nums", rank <= 3 ? "text-seal" : "text-ink-3")}>
                      {String(rank).padStart(2, "0")}
                    </span>
                    <span className="truncate text-sm text-ink">{modelLabel(row)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-3">
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <span>{hub.scoredTrackNames[row.track]}</span>
                      <span aria-hidden="true">·</span>
                      <EngineInline engine={row.engine} />
                      {row.date ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{row.date.slice(0, 10)}</span>
                        </>
                      ) : null}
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

export function defaultDirForHardwareSort(key: HardwareSortKey): SortDir {
  return ASCENDING_FIRST.has(key) ? "asc" : "desc";
}

function HardwareKpiRowMeta({ row }: { row: UnifiedBenchmarkRow | null }) {
  if (!row) return <p className="mt-1 text-xs text-ink-2">—</p>;
  return (
    <div className="mt-1 flex min-w-0 items-center gap-1 text-xs text-ink-2">
      <span className="min-w-0 truncate">{modelLabel(row)}</span>
      <span className="shrink-0">·</span>
      <EngineInline engine={row.engine} tone="ink-2" className="shrink-0" />
    </div>
  );
}

export function HardwareProfileKpiGrid({
  profile,
  locale,
}: {
  profile: HardwareProfileSummary;
  locale: Locale;
}) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.hardwarePage;
  return (
    <dl className="grid grid-cols-2 gap-px border-y border-rule-strong bg-rule lg:grid-cols-4">
      <div className="min-w-0 bg-paper px-4 py-3">
        <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
          {t.deviceSpecLabel}
        </dt>
        <dd className="mt-1 flex min-h-8 items-center truncate text-lg leading-8 text-ink">
          <span className="truncate">
            {formatHardwareDisplay(profile.key, profile.label, locale)}
          </span>
        </dd>
        <p className="mt-1 truncate font-mono text-xs text-ink-3">
          {t.vendors[profile.classified.vendor]} ·{" "}
          {profile.classified.budgetGb !== null
            ? `${profile.classified.budgetGb} GB`
            : profile.classified.accelerator.toUpperCase()}{" "}
          · {hub.overview.modelsCount(profile.modelCount)}
        </p>
      </div>
      <div className="min-w-0 bg-paper px-4 py-3">
        <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
          {t.topQualityLabel}
        </dt>
        <dd className="mt-1 flex min-h-8 items-baseline font-mono text-2xl leading-8 tabular-nums text-seal">
          {profile.bestQuality?.passRate !== null &&
          profile.bestQuality?.passRate !== undefined
            ? `${(profile.bestQuality.passRate * 100).toFixed(1)}%`
            : "—"}
        </dd>
        <HardwareKpiRowMeta row={profile.bestQuality} />
      </div>
      <div className="min-w-0 bg-paper px-4 py-3">
        <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
          {t.topSpeedLabel}
        </dt>
        <dd className="mt-1 flex min-h-8 items-baseline font-mono text-2xl leading-8 tabular-nums text-ink">
          {profile.bestSpeed?.speed !== null &&
          profile.bestSpeed?.speed !== undefined ? (
            <>
              {profile.bestSpeed.speed.toFixed(1)}
              <span className="ms-1 text-xs text-ink-3">tok/s</span>
            </>
          ) : (
            "—"
          )}
        </dd>
        <HardwareKpiRowMeta row={profile.bestSpeed} />
      </div>
      <div className="min-w-0 bg-paper px-4 py-3">
        <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
          {t.topTuningLabel}
        </dt>
        <dd className="mt-1 flex min-h-8 items-baseline font-mono text-2xl leading-8 tabular-nums text-ink">
          {profile.bestTuning?.launchConfig?.tuning?.gain_pct !== undefined
            ? `+${profile.bestTuning.launchConfig.tuning.gain_pct.toFixed(1)}%`
            : "—"}
        </dd>
        <HardwareKpiRowMeta row={profile.bestTuning} />
      </div>
    </dl>
  );
}
