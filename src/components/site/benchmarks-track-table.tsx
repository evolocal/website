"use client";

import {
  AgentColdPrefillCell,
  AgentContextDepthCell,
  AgentLongCtxDecodeCell,
  AgentTaskStabilityCell,
  AgentWarmFeelCell,
} from "@/components/site/agent-interaction-cells";
import { SortHeader } from "@/components/site/benchmarks-table-parts";
import {
  CleanEnvCell,
  CleanMemoryCell,
  CleanModelCell,
  CleanSpeedCell,
  CoreSparkline,
  handleInteractiveRowKeyDown,
  TrackMobileCardList,
} from "@/components/site/benchmarks-track-table-cells";
import { OsScoreCell } from "@/components/site/os-ops-scores";
import { MetricBar } from "@/components/ui/metric-bar";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import type { BenchmarkSort, SortKey } from "@/modules/community/benchmark-rows";
import {
  VISION_CATEGORY_KEYS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import type { RankedTrackEntry } from "@/modules/community/benchmark-unified";
import { OS_OPS_PLATFORMS } from "@/modules/community/os-ops";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { clampPage, totalPages } from "@/modules/content/filters";

interface BenchmarksTrackTableDataProps {
  track: ScoredTrackSlug;
  entries: readonly RankedTrackEntry[];
  sort: BenchmarkSort;
  onSort: (key: SortKey) => void;
}

interface BenchmarksTrackTableSelectionProps {
  activeRunKey: string | null;
  onSelectEntry: (entry: RankedTrackEntry) => void;
  comparedKeys: readonly string[];
  onToggleCompare: (key: string) => void;
}

interface BenchmarksTrackTablePagingProps {
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
}

interface BenchmarksTrackTableExtraProps {
  onPageSizeChange?: (pageSize: number) => void;
  syncing?: boolean;
  locale?: Locale;
}

type BenchmarksTrackTableProps = BenchmarksTrackTableDataProps &
  BenchmarksTrackTableSelectionProps &
  BenchmarksTrackTablePagingProps &
  BenchmarksTrackTableExtraProps;

export function BenchmarksTrackTable({
  track,
  entries,
  sort,
  onSort,
  activeRunKey,
  onSelectEntry,
  comparedKeys,
  onToggleCompare,
  page = 1,
  pageSize = DEFAULT_LIST_PAGE_SIZE,
  onPageChange,
  onPageSizeChange,
  syncing = false,
  locale = DEFAULT_LOCALE,
}: BenchmarksTrackTableProps) {
  const t = getBenchmarksHubMessages(locale).table;
  const pages = totalPages(entries.length, pageSize);
  const safePage = clampPage(page, entries.length, pageSize);
  const start = (safePage - 1) * pageSize;
  const shown = entries.slice(start, start + pageSize);

  return (
    <div className="@container">
      <ScrollArea axis="x" stickyHorizontal className="hidden @min-[60rem]:block">
        <table className="w-full border-collapse border-y border-ink text-start text-sm">
          <thead>
            <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.08em] text-ink-3">
              <th className="w-10 py-inset-row-y ps-1 pe-2 text-end font-normal">{t.rank}</th>
              <th className="min-w-[220px] py-inset-row-y pe-4 text-start font-normal">{t.model}</th>
              {track === "vision" && (
                <>
                  <SortHeader label={t.passRate} sortKey="pass_rate" sort={sort} onSort={onSort} align="end" className="w-28 pe-3" />
                  {VISION_CATEGORY_KEYS.map((key) => (
                    <SortHeader
                      key={key}
                      label={t.visionColumns[key]}
                      sortKey={key}
                      sort={sort}
                      onSort={onSort}
                      align="end"
                      compact
                      className="w-24 pe-3"
                    />
                  ))}
                  <SortHeader label={t.speed} sortKey="speed" sort={sort} onSort={onSort} align="end" className="w-28 pe-3" />
                </>
              )}
              {track === "os-ops" && (
                <>
                  <SortHeader label={t.passRate} sortKey="pass_rate" sort={sort} onSort={onSort} align="end" className="w-28 pe-3" />
                  {OS_OPS_PLATFORMS.map((platform) => (
                    <SortHeader
                      key={platform.key}
                      label={platform.label}
                      sortKey={platform.key}
                      sort={sort}
                      onSort={onSort}
                      align="end"
                      compact
                      className="w-24 pe-3"
                    />
                  ))}
                  <SortHeader label={t.speed} sortKey="speed" sort={sort} onSort={onSort} align="end" className="w-28 pe-3" />
                  <th className="min-w-[160px] py-inset-row-y pe-3 text-start font-normal">{t.environment}</th>
                </>
              )}
              {track === "agent" && (
                <>
                  <SortHeader label={locale === "zh" ? "任务 / 工具" : "Task / Tool"} sortKey="pass_rate" sort={sort} onSort={onSort} align="end" compact className="w-28 pe-3" />
                  <th className="w-28 py-inset-row-y pe-3 text-end font-normal">{locale === "zh" ? "上下文深度" : "Context"}</th>
                  <SortHeader label={locale === "zh" ? "冷预填充" : "Cold Prefill"} sortKey="cold_prefill" sort={sort} onSort={onSort} align="end" compact className="w-24 pe-3" />
                  <SortHeader label={locale === "zh" ? "热首字 / KV" : "Warm / KV"} sortKey="warm_ttft" sort={sort} onSort={onSort} align="end" compact className="w-24 pe-3" />
                  <SortHeader label={locale === "zh" ? "长文解码" : "Decode"} sortKey="speed" sort={sort} onSort={onSort} align="end" compact className="w-28 pe-3" />
                  <SortHeader label={t.memory} sortKey="memory" sort={sort} onSort={onSort} align="end" compact className="w-24 pe-3" />
                </>
              )}
              {track === "core" && (
                <>
                  <SortHeader label={t.passRate} sortKey="pass_rate" sort={sort} onSort={onSort} align="end" className="w-36 pe-4" />
                  <SortHeader label={t.speed} sortKey="speed" sort={sort} onSort={onSort} align="end" className="w-44 pe-4" />
                  <SortHeader label={t.memory} sortKey="memory" sort={sort} onSort={onSort} align="end" className="w-28 pe-4" />
                  <th className="min-w-[180px] py-inset-row-y pe-4 text-start font-normal">{t.environment}</th>
                </>
              )}
              <th className="w-24 py-inset-row-y pe-1 text-end font-normal">{t.actions}</th>
            </tr>
          </thead>
          <tbody className={cn(syncing && "opacity-60 transition-opacity")}>
            {shown.map((entry) => {
              const { row, rank } = entry;
              const isSelected = activeRunKey === row.key;
              const isCompared = comparedKeys.includes(row.key);
              return (
                <tr
                  key={row.key}
                  data-track-row={row.key}
                  tabIndex={0}
                  onClick={() => onSelectEntry(entry)}
                  onKeyDown={(event) => handleInteractiveRowKeyDown(event, entry, onSelectEntry)}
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
                    <CleanModelCell
                      row={row}
                      showAgentBadge={track === "agent"}
                      showEngine={track === "vision" || track === "agent"}
                      showMemoryOverrideBadge={track === "vision" || track === "agent"}
                      locale={locale}
                    />
                  </td>

                  {track === "vision" && (
                    <>
                      <td className="py-3 pe-3 text-end align-middle">
                        <MetricBar rate={row.passRate} passed={row.passed} total={row.total} align="end" size="sm" className="ms-auto w-24" />
                      </td>
                      {VISION_CATEGORY_KEYS.map((key) => (
                        <td key={key} className="py-3 pe-3 text-end align-middle">
                          <OsScoreCell score={row.categoryScores?.[key]} align="end" />
                        </td>
                      ))}
                      <td className="py-3 pe-3 align-middle">
                        <CleanSpeedCell row={row} locale={locale} />
                      </td>
                    </>
                  )}

                  {track === "os-ops" && (
                    <>
                      <td className="py-3 pe-3 text-end align-middle">
                        <MetricBar rate={row.passRate} passed={row.passed} total={row.total} align="end" size="sm" className="ms-auto w-24" />
                      </td>
                      {OS_OPS_PLATFORMS.map((platform) => (
                        <td key={platform.key} className="py-3 pe-3 text-end align-middle">
                          <OsScoreCell score={row.categoryScores?.[platform.key]} align="end" />
                        </td>
                      ))}
                      <td className="py-3 pe-3 align-middle">
                        <CleanSpeedCell row={row} locale={locale} />
                      </td>
                      <td className="py-3 pe-3 align-middle">
                        <CleanEnvCell entry={entry} locale={locale} />
                      </td>
                    </>
                  )}

                  {track === "agent" && (
                    <>
                      <td className="py-3 pe-3 align-middle">
                        <AgentTaskStabilityCell row={row} align="end" locale={locale} />
                      </td>
                      <td className="py-3 pe-3 align-middle">
                        <AgentContextDepthCell row={row} align="end" locale={locale} />
                      </td>
                      <td className="py-3 pe-3 align-middle">
                        <AgentColdPrefillCell row={row} align="end" locale={locale} />
                      </td>
                      <td className="py-3 pe-3 align-middle">
                        <AgentWarmFeelCell row={row} align="end" locale={locale} />
                      </td>
                      <td className="py-3 pe-3 align-middle">
                        <AgentLongCtxDecodeCell row={row} align="end" locale={locale} />
                      </td>
                      <td className="py-3 pe-3 align-middle">
                        <CleanMemoryCell row={row} locale={locale} />
                      </td>
                    </>
                  )}

                  {track === "core" && (
                    <>
                      <td className="py-3 pe-4 text-end align-middle">
                        <div className="inline-flex items-center justify-end gap-2">
                          <CoreSparkline row={row} />
                          <MetricBar rate={row.passRate} passed={row.passed} total={row.total} align="end" size="sm" className="w-24" />
                        </div>
                      </td>
                      <td className="py-3 pe-4 align-middle">
                        <CleanSpeedCell row={row} locale={locale} />
                      </td>
                      <td className="py-3 pe-4 align-middle">
                        <CleanMemoryCell row={row} locale={locale} />
                      </td>
                      <td className="py-3 pe-4 align-middle">
                        <CleanEnvCell entry={entry} locale={locale} />
                      </td>
                    </>
                  )}

                  <td
                    className="py-3 pe-1 text-end align-middle"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <button
                      type="button"
                      aria-pressed={isCompared}
                      onClick={() => onToggleCompare(row.key)}
                      className={cn(
                        "inline-flex h-7 max-sm:min-h-11 cursor-pointer items-center justify-center border px-2 font-mono text-[11px] leading-4 whitespace-nowrap transition-colors",
                        isCompared
                          ? "border-seal bg-surface-selected text-seal"
                          : "border-rule-strong text-ink-2 hover:border-ink hover:text-ink",
                      )}
                    >
                      <span className="optical-trim">
                        {isCompared ? t.addedCompare : t.addCompare}
                      </span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollArea>

      <TrackMobileCardList
        track={track}
        entries={shown}
        activeRunKey={activeRunKey}
        onSelectEntry={onSelectEntry}
        comparedKeys={comparedKeys}
        onToggleCompare={onToggleCompare}
        syncing={syncing}
        locale={locale}
      />

      {onPageChange && (
        <Pagination
          page={safePage}
          totalPages={pages}
          total={entries.length}
          pageSize={pageSize}
          pageSizeOptions={ALLOWED_PAGE_SIZES}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          busy={syncing}
          locale={locale}
        />
      )}
    </div>
  );
}
