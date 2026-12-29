"use client";

import { useState } from "react";

import {
  AgentColdPrefillCell,
  AgentContextDepthCell,
  AgentIdentityBadges,
  AgentLongCtxDecodeCell,
  AgentTaskStabilityCell,
  AgentWarmFeelCell,
} from "@/components/site/agent-interaction-cells";
import { ModelOrgLogo } from "@/components/site/benchmarks-model-cells";
import { SortHeader } from "@/components/site/benchmarks-table-parts";
import {
  formatTuningGainPct,
  TuningGainBadge,
} from "@/components/site/benchmarks-tuning-badge";
import { OsScoreCell } from "@/components/site/os-ops-scores";
import { Button } from "@/components/ui/button";
import { MetricBar } from "@/components/ui/metric-bar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import {
  modelLabel,
  type BenchmarkSort,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import {
  CORE_CATEGORY_KEYS,
  VISION_CATEGORY_KEYS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import type {
  RankedTrackEntry,
  UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";
import { OS_OPS_PLATFORMS } from "@/modules/community/os-ops";

const PAGE_SIZE = 25;

function CoreSparkline({ row }: { row: UnifiedBenchmarkRow }) {
  const scores = row.categoryScores;
  if (!scores) return null;
  const vals = CORE_CATEGORY_KEYS.map((k) => scores[k]?.passRate ?? null);
  if (vals.every((v) => v === null)) return null;
  return (
    <span aria-hidden="true" className="inline-flex h-4 items-end gap-1">
      {vals.map((val, idx) => {
        const pct = val !== null ? Math.max(15, Math.round(val * 100)) : 0;
        const high = val !== null && val >= 0.92;
        return (
          <span
            key={CORE_CATEGORY_KEYS[idx]}
            className={cn("w-1", high ? "bg-seal" : "bg-ink-3/45")}
            style={{ height: val !== null ? `${pct}%` : "2px" }}
          />
        );
      })}
    </span>
  );
}

function CleanModelCell({
  row,
  showAgentBadge,
  locale,
}: {
  row: UnifiedBenchmarkRow;
  showAgentBadge: boolean;
  locale: Locale;
}) {
  const t = getBenchmarksHubMessages(locale).table;
  const title = modelLabel(row);
  const identity = resolveModelPublishingIdentity({
    title,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    baseModel: row.meta?.base_model,
    sources: row.meta?.sources ?? [],
  });
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ModelOrgLogo org={identity.org} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex min-h-5 flex-wrap items-center gap-2">
          <span className="truncate text-sm leading-5 text-ink" title={row.artifactId}>
            {title}
          </span>
          {row.meta?.quantization && (
            <span
              data-quant-badge="true"
              className="inline-flex h-5 shrink-0 items-center border border-rule bg-surface-subtle px-inset-micro-tight-x font-mono text-[11px] leading-4 text-ink-2"
            >
              <span className="optical-trim">{row.meta.quantization}</span>
            </span>
          )}
          {showAgentBadge && row.agentId && (
            <AgentIdentityBadges
              agentId={row.agentId}
              protocolMode={row.agentMetrics?.protocol_mode}
              locale={locale}
            />
          )}
        </div>
        <div className="mt-1 flex min-h-5 flex-wrap items-center gap-2 font-mono text-[11px] leading-4 text-ink-3">
          {identity.org && <span>{identity.org}</span>}
          <span className={row.provenance === "official" ? "text-seal" : "text-ink-2"}>
            {row.provenance === "official"
              ? t.provenanceOfficial
              : t.provenanceCommunity(row.sampleCount ?? 1)}
          </span>
        </div>
      </div>
    </div>
  );
}

function CleanSpeedCell({ row, locale }: { row: UnifiedBenchmarkRow; locale: Locale }) {
  const tuning = row.launchConfig?.tuning;
  const hasGain = formatTuningGainPct(tuning?.gain_pct) !== null;
  const hasTuningPair =
    tuning?.base_tps !== undefined &&
    Number.isFinite(tuning.base_tps) &&
    tuning?.tuned_tps !== undefined &&
    Number.isFinite(tuning.tuned_tps);
  if (row.speed === null) return <span className="font-mono text-xs text-ink-3">—</span>;
  return (
    <div className="text-end font-mono tabular-nums">
      <div className="flex min-h-5 items-baseline justify-end gap-1 leading-5">
        <span className="text-sm text-ink">{row.speed.toFixed(1)}</span>
        <span className="text-[11px] text-ink-3">tok/s</span>
      </div>
      <div className="mt-1 flex min-h-5 items-center justify-end gap-2 whitespace-nowrap text-[11px] leading-4 text-ink-3">
        <span>
          {hasTuningPair && tuning?.base_tps !== undefined && tuning?.tuned_tps !== undefined
            ? `${tuning.base_tps.toFixed(1)} → ${tuning.tuned_tps.toFixed(1)}`
            : row.speedMetric === "output_tps"
              ? "output"
              : "decode"}
        </span>
        {tuning && hasGain && <TuningGainBadge tuning={tuning} locale={locale} />}
      </div>
    </div>
  );
}

function CleanMemoryCell({ row, locale }: { row: UnifiedBenchmarkRow; locale: Locale }) {
  const t = getBenchmarksHubMessages(locale).table;
  const primary = row.peakGpuMemBytes ?? row.peakMemBytes;
  if (primary === null) return <span className="font-mono text-xs text-ink-3">—</span>;
  const label =
    row.peakGpuMemBytes !== null
      ? t.vramMem
      : row.hardwareProfile.accelerator === "unified"
        ? t.unifiedMem
        : t.ramMem;
  return (
    <div className="text-end font-mono tabular-nums">
      <div className="min-h-5 text-sm leading-5 text-ink">{formatBytes(primary)}</div>
      <div className="mt-1 flex min-h-5 items-center justify-end text-[11px] leading-4 text-ink-3">
        {label}
      </div>
    </div>
  );
}

function CleanEnvCell({
  entry,
  locale,
}: {
  entry: RankedTrackEntry;
  locale: Locale;
}) {
  const t = getBenchmarksHubMessages(locale).table;
  const { row, otherConfigs, hardwareCount } = entry;
  const hwText = formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale);
  return (
    <div className="min-w-0">
      <div className="min-h-5 truncate text-sm leading-5 text-ink" title={hwText}>
        {hwText}
      </div>
      <div className="mt-1 flex min-h-5 flex-wrap items-center gap-2 font-mono text-[11px] leading-4 text-ink-3">
        <span className="text-seal">{row.engine}</span>
        {row.reasoningMode === "on" && <span>R:ON</span>}
        {otherConfigs.length > 0 && (
          <span>
            · {hardwareCount > 1 ? t.devicesTested(hardwareCount) : t.moreConfigs(otherConfigs.length)}
          </span>
        )}
      </div>
    </div>
  );
}

export function BenchmarksTrackTable({
  track,
  entries,
  sort,
  onSort,
  activeRunKey,
  onSelectEntry,
  comparedKeys,
  onToggleCompare,
  locale = DEFAULT_LOCALE,
}: {
  track: ScoredTrackSlug;
  entries: readonly RankedTrackEntry[];
  sort: BenchmarkSort;
  onSort: (key: SortKey) => void;
  activeRunKey: string | null;
  onSelectEntry: (entry: RankedTrackEntry) => void;
  comparedKeys: readonly string[];
  onToggleCompare: (key: string) => void;
  locale?: Locale;
}) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const t = getBenchmarksHubMessages(locale).table;
  const shown = entries.slice(0, visibleCount);
  const remaining = entries.length - shown.length;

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
          <tbody>
            {shown.map((entry) => {
              const { row, rank } = entry;
              const isSelected = activeRunKey === row.key;
              const isCompared = comparedKeys.includes(row.key);
              return (
                <tr
                  key={row.key}
                  data-track-row={row.key}
                  onClick={() => onSelectEntry(entry)}
                  className={cn(
                    "cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover",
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
                    <CleanModelCell row={row} showAgentBadge={track === "agent"} locale={locale} />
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
                        "inline-flex h-7 cursor-pointer items-center justify-center border px-2 font-mono text-[11px] leading-4 whitespace-nowrap transition-colors",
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

      <ul className="divide-y divide-rule border-y border-ink @min-[60rem]:hidden">
        {shown.map((entry) => {
          const { row, rank } = entry;
          const isCompared = comparedKeys.includes(row.key);
          return (
            <li
              key={row.key}
              onClick={() => onSelectEntry(entry)}
              className={cn(
                "cursor-pointer space-y-2 py-3 transition-colors hover:bg-surface-hover",
                activeRunKey === row.key && "bg-surface-selected px-2",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <span className={cn("font-mono text-xs tabular-nums", rank <= 3 ? "text-seal" : "text-ink-3")}>
                    {String(rank).padStart(2, "0")}
                  </span>
                  <CleanModelCell row={row} showAgentBadge={track === "agent"} locale={locale} />
                </div>
                <span className="shrink-0 font-mono text-sm tabular-nums text-ink">
                  {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-2">
                <span>
                  {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)} ·{" "}
                  <span className="text-seal">{row.engine}</span>
                </span>
                <div className="flex items-center gap-2">
                  <span>{row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}</span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleCompare(row.key);
                    }}
                    className={cn(
                      "inline-flex h-7 items-center justify-center border px-2 font-mono text-[11px] leading-4",
                      isCompared ? "border-seal text-seal" : "border-rule-strong text-ink-2",
                    )}
                  >
                    <span className="optical-trim">
                      {isCompared ? t.addedCompare : t.addCompare}
                    </span>
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {remaining > 0 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="font-mono text-xs text-ink-3">
            {shown.length} / {entries.length}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
              +{Math.min(PAGE_SIZE, remaining)}
            </Button>
            {remaining > PAGE_SIZE && (
              <Button size="sm" variant="ghost" onClick={() => setVisibleCount(entries.length)}>
                {locale === "zh" ? "全部显示" : "Show all"}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
