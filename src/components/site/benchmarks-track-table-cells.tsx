"use client";

import type { KeyboardEvent } from "react";

import {
  AgentIdentityBadges,
  shouldShowFailureStatus,
} from "@/components/site/agent-interaction-cells";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { ModelOrgLogo } from "@/components/site/benchmarks-model-cells";
import {
  formatTuningGainPct,
  TuningGainBadge,
} from "@/components/site/benchmarks-tuning-badge";
import type { Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import {
  formatScenarioName,
  formatScenarioShortName,
} from "@/modules/community/agent-interaction";
import { modelLabel } from "@/modules/community/benchmark-rows";
import {
  CORE_CATEGORY_KEYS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import type {
  RankedTrackEntry,
  UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";

export function handleInteractiveRowKeyDown<T>(
  event: KeyboardEvent<HTMLElement>,
  item: T,
  onSelect: (item: T) => void,
): void {
  if (event.target !== event.currentTarget) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    onSelect(item);
  }
}

export function CoreSparkline({ row }: { row: UnifiedBenchmarkRow }) {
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

export function CleanModelCell({
  row,
  showAgentBadge,
  showEngine = false,
  showMemoryOverrideBadge = false,
  locale,
}: {
  row: UnifiedBenchmarkRow;
  showAgentBadge: boolean;
  showEngine?: boolean;
  showMemoryOverrideBadge?: boolean;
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
          {showEngine && row.engine && <EngineInline engine={row.engine} />}
          {showAgentBadge && row.agentMetrics?.scenario_id && (
            <span
              data-scenario-tag="true"
              title={formatScenarioName(row.agentMetrics.scenario_id, locale)}
              className="inline-flex h-5 max-w-[20ch] shrink-0 items-center border border-rule px-inset-micro-tight-x py-0 font-mono text-[11px] leading-5 text-ink-2"
            >
              <span className="truncate">
                {formatScenarioShortName(row.agentMetrics.scenario_id, locale)}
              </span>
            </span>
          )}
          {showMemoryOverrideBadge && (
            <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
          )}
        </div>
      </div>
    </div>
  );
}

export function CleanSpeedCell({ row, locale }: { row: UnifiedBenchmarkRow; locale: Locale }) {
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

export function CleanMemoryCell({ row, locale }: { row: UnifiedBenchmarkRow; locale: Locale }) {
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

export function CleanEnvCell({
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
        <EngineInline engine={row.engine} />
        {row.reasoningMode === "on" && <span>R:ON</span>}
        <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
        {otherConfigs.length > 0 && (
          <span>
            · {hardwareCount > 1 ? t.devicesTested(hardwareCount) : t.moreConfigs(otherConfigs.length)}
          </span>
        )}
      </div>
    </div>
  );
}

interface TrackMobileCardListCoreProps {
  track: ScoredTrackSlug;
  entries: readonly RankedTrackEntry[];
  activeRunKey: string | null;
  onSelectEntry: (entry: RankedTrackEntry) => void;
}

interface TrackMobileCardListActionProps {
  comparedKeys: readonly string[];
  onToggleCompare: (key: string) => void;
  syncing?: boolean;
  locale: Locale;
}

export function TrackMobileCardList({
  track,
  entries,
  activeRunKey,
  onSelectEntry,
  comparedKeys,
  onToggleCompare,
  syncing = false,
  locale,
}: TrackMobileCardListCoreProps & TrackMobileCardListActionProps) {
  const t = getBenchmarksHubMessages(locale).table;
  const agentT = getBenchmarksAgentInteractionMessages(locale);
  return (
    <ul
      className={cn(
        "divide-y divide-rule border-y border-ink @min-[60rem]:hidden",
        syncing && "opacity-60 transition-opacity",
      )}
    >
      {entries.map((entry) => {
        const { row, rank } = entry;
        const isCompared = comparedKeys.includes(row.key);
        const showAgentStatusFail = track === "agent" && shouldShowFailureStatus(row);
        return (
          <li
            key={row.key}
            data-track-row={row.key}
            tabIndex={0}
            onClick={() => onSelectEntry(entry)}
            onKeyDown={(event) => handleInteractiveRowKeyDown(event, entry, onSelectEntry)}
            className={cn(
              "cursor-pointer space-y-2 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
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
              <div className="shrink-0 text-end font-mono tabular-nums">
                <div className="text-sm leading-5 text-ink">
                  {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                </div>
                {track === "agent" && row.passed !== null && row.total !== null && row.total > 0 && (
                  <div className="text-[11px] leading-4 text-ink-3">
                    {row.passed}/{row.total}
                  </div>
                )}
                {showAgentStatusFail && row.agentMetrics && (
                  <div className="text-[11px] leading-4 text-red">
                    {agentT.completionStatuses[row.agentMetrics.completion_status]}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-2">
              <span className="inline-flex flex-wrap items-center gap-2">
                <span className="inline-flex flex-wrap items-center gap-1">
                  <span>{formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}</span>
                  <span>·</span>
                  <EngineInline engine={row.engine} />
                </span>
                <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
              </span>
              <div className="ms-auto flex shrink-0 items-center gap-2">
                <span>{row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}</span>
                <button
                  type="button"
                  aria-pressed={isCompared}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleCompare(row.key);
                  }}
                  className={cn(
                    "inline-flex min-h-7 max-sm:min-h-11 cursor-pointer items-center justify-center border px-2 py-0 font-mono text-[11px] leading-4",
                    isCompared ? "border-seal bg-surface-selected text-seal" : "border-rule-strong text-ink-2",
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
  );
}
