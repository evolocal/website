import type { ReactNode } from "react";

import {
  formatTuningGainPct,
  tuningGainToneClass,
} from "@/components/site/benchmarks-tuning-badge";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import { getBenchmarksOsOpsMessages } from "@/lib/i18n/messages/benchmarks-os-ops";
import { cn } from "@/lib/utils";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import type { BenchmarkSummary, TuningFilter } from "@/modules/community/benchmark-rows";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_PLATFORMS, OS_OPS_SUITE } from "@/modules/community/os-ops";

interface StatLabelProps {
  label: string;
  mobileLabel?: string;
  title?: string;
}

interface StatPresentationProps {
  accent?: boolean;
  compactMobile?: boolean;
}

interface StatProps extends StatLabelProps, StatPresentationProps {
  value: ReactNode;
  note: ReactNode;
}

function Stat({
  label,
  mobileLabel,
  value,
  note,
  title,
  accent = false,
  compactMobile = false,
}: StatProps) {
  return (
    <div
      className={
        compactMobile
          ? "min-w-0 bg-paper px-3 py-inset-nested sm:px-5"
          : "min-w-0 bg-paper px-inset-nested py-inset-nested sm:px-5"
      }
    >
      <dt className="truncate font-mono text-[11px] tracking-[0.12em] text-ink-3">
        {mobileLabel ? (
          <>
            <span className="sm:hidden">{mobileLabel}</span>
            <span className="hidden sm:inline">{label}</span>
          </>
        ) : (
          label
        )}
      </dt>
      <dd
        className={`mt-rel-tight flex items-baseline font-mono leading-8 tabular-nums ${compactMobile ? "text-lg sm:text-2xl" : "text-2xl"} ${accent ? "text-seal" : "text-ink"}`}
      >
        {value}
      </dd>
      <p
        className={`mt-rel-atomic truncate text-ink-2 ${compactMobile ? "text-[11px] sm:text-xs" : "text-xs"}`}
        title={title}
      >
        {note}
      </p>
    </div>
  );
}

function leaderNote(
  entry: { label: string; hardware: string; hardwareKey?: string } | null,
  emptyText: string,
  locale: Locale,
) {
  if (!entry) return { note: emptyText, title: undefined };
  const hardware = formatHardwareDisplay(entry.hardwareKey ?? entry.hardware, entry.hardware, locale);
  return {
    note: (
      <>
        {entry.label}
        <span className="text-ink-3"> · {hardware}</span>
      </>
    ),
    title: `${entry.label} · ${hardware}`,
  };
}

function Unit({ children }: { children: ReactNode }) {
  return <span className="ms-1 text-xs leading-none text-ink-3">{children}</span>;
}

interface BenchmarksSummaryFilterProps {
  suite?: string;
  tuningFilter?: TuningFilter;
  onSelectTuningFilter?: (next: TuningFilter) => void;
}

interface BenchmarksSummaryViewProps {
  loading?: boolean;
  locale?: Locale;
}

interface BenchmarksSummaryBarProps extends BenchmarksSummaryFilterProps, BenchmarksSummaryViewProps {
  summary: BenchmarkSummary;
}

export function BenchmarksSummaryBar({
  summary,
  suite,
  loading = false,
  tuningFilter = "all",
  onSelectTuningFilter,
  locale = DEFAULT_LOCALE,
}: BenchmarksSummaryBarProps) {
  const t = getBenchmarksMessages(locale).summary;
  const osOpsT = getBenchmarksOsOpsMessages(locale);
  const agentT = getBenchmarksAgentInteractionMessages(locale);
  const showOsOps = suite === OS_OPS_SUITE;
  const showAgent = suite === AGENT_INTERACTION_SUITE;
  const pass = leaderNote(summary.bestPass, t.noRecords, locale);
  const speed = leaderNote(summary.bestSpeed, t.noRecords, locale);
  const memory = leaderNote(summary.lowestMemory, t.noRecords, locale);
  const latency = leaderNote(summary.bestLatency, t.noRecords, locale);
  const memoryParts = summary.lowestMemory
    ? [
        summary.lowestMemory.ram !== null ? `${t.ramPrefix} ${formatBytes(summary.lowestMemory.ram)}` : null,
        summary.lowestMemory.vram !== null ? `${t.vramPrefix} ${formatBytes(summary.lowestMemory.vram)}` : null,
      ].filter(Boolean)
    : [];
  const [memoryValue, memoryUnit] = summary.lowestMemory
    ? formatBytes(summary.lowestMemory.bytes).split(" ")
    : ["—", ""];
  const [latencyValue, latencyUnit] = summary.bestLatency
    ? formatLatency(summary.bestLatency.ms).split(" ")
    : ["—", ""];
  const runsUnavailable = summary.totalRuns === null;
  const runsNote =
    summary.officialCount !== null && summary.communityCount !== null
      ? t.totalRunsNote(summary.officialCount, summary.communityCount)
      : summary.officialCount !== null
        ? t.officialScopeNote
        : summary.communityGroupCount !== null
          ? t.aggregatesScopeNote(summary.communityGroupCount)
          : summary.communityCount !== null
            ? t.submissionsScopeNote
            : loading
              ? t.loading
              : t.noRecords;
  const modelsNote = runsUnavailable
    ? loading
      ? t.loading
      : t.noRecords
    : t.modelsNote(summary.hardwareCount, summary.engineCount, summary.quantCount);

  const bestGain = summary.bestTunedGain;
  const bestGainPctText = bestGain ? formatTuningGainPct(bestGain.gainPct) : null;
  const bestGainHardware = bestGain
    ? formatHardwareDisplay(bestGain.hardwareKey, bestGain.hardware, locale)
    : "";
  const tuningFilterActive = tuningFilter !== "all";

  return (
    <div>
      {showAgent ? (
        (() => {
          const best = summary.bestAgentMetrics;
          const bestDecode = best.longCtxDecode ?? summary.bestSpeed;
          const prefillNote = leaderNote(best.coldPrefill, t.noRecords, locale);
          const warmNote = leaderNote(best.warmTtft, t.noRecords, locale);
          const decodeNote = leaderNote(bestDecode, t.noRecords, locale);
          const cacheNote = leaderNote(best.cacheHit, t.noRecords, locale);
          const [warmVal, warmUnit] = best.warmTtft
            ? formatLatency(best.warmTtft.ms).split(" ")
            : ["—", ""];
          return (
            <dl
              data-agent-summary="true"
              className="grid grid-cols-2 gap-px border-y border-rule-strong bg-rule sm:grid-cols-3 xl:grid-cols-6"
            >
              <Stat
                label={t.totalRunsLabel}
                value={summary.totalRuns ?? "—"}
                note={runsNote}
                title={runsNote}
              />
              <Stat
                label={t.modelsLabel}
                value={runsUnavailable ? "—" : summary.modelCount}
                note={modelsNote}
                title={runsUnavailable ? undefined : modelsNote}
              />
              <Stat
                label={agentT.summaryTopLabels.coldPrefill}
                accent
                value={
                  best.coldPrefill ? (
                    <>
                      {best.coldPrefill.tps.toFixed(0)}
                      <Unit>tok/s</Unit>
                    </>
                  ) : (
                    "—"
                  )
                }
                note={prefillNote.note}
                title={prefillNote.title}
              />
              <Stat
                label={agentT.summaryTopLabels.warmTtft}
                value={
                  <>
                    {warmVal}
                    {warmUnit && <Unit>{warmUnit}</Unit>}
                  </>
                }
                note={warmNote.note}
                title={warmNote.title}
              />
              <Stat
                label={agentT.summaryTopLabels.longCtxDecode}
                value={
                  bestDecode ? (
                    <>
                      {bestDecode.tps.toFixed(1)}
                      <Unit>tok/s</Unit>
                    </>
                  ) : (
                    "—"
                  )
                }
                note={decodeNote.note}
                title={decodeNote.title}
              />
              <Stat
                label={agentT.summaryTopLabels.cacheHit}
                value={best.cacheHit ? `${(best.cacheHit.rate * 100).toFixed(1)}%` : "—"}
                note={cacheNote.note}
                title={cacheNote.title}
              />
            </dl>
          );
        })()
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-px border-y border-rule-strong bg-rule sm:grid-cols-3 xl:grid-cols-6">
            <Stat
              label={t.totalRunsLabel}
              value={summary.totalRuns ?? "—"}
              note={runsNote}
              title={runsNote}
            />
            <Stat
              label={t.modelsLabel}
              value={runsUnavailable ? "—" : summary.modelCount}
              note={modelsNote}
              title={runsUnavailable ? undefined : modelsNote}
            />
            <Stat
              label={t.bestPassLabel}
              accent
              value={summary.bestPass ? `${(summary.bestPass.rate * 100).toFixed(1)}%` : "—"}
              note={pass.note}
              title={pass.title}
            />
            <Stat
              label={t.bestSpeedLabel}
              value={
                summary.bestSpeed ? (
                  <>
                    {summary.bestSpeed.tps.toFixed(1)}
                    <Unit>tok/s</Unit>
                  </>
                ) : (
                  "—"
                )
              }
              note={speed.note}
              title={speed.title}
            />
            <Stat
              label={t.lowestMemoryLabel}
              value={
                <>
                  {memoryValue}
                  {memoryUnit && <Unit>{memoryUnit}</Unit>}
                </>
              }
              note={memory.note}
              title={memory.title ? `${memory.title}${memoryParts.length ? ` · ${memoryParts.join(" + ")}` : ""}` : undefined}
            />
            <Stat
              label={t.bestLatencyLabel}
              value={
                <>
                  {latencyValue}
                  {latencyUnit && <Unit>{latencyUnit}</Unit>}
                </>
              }
              note={latency.note}
              title={latency.title}
            />
          </dl>
          {showOsOps && (
            <dl className="grid grid-cols-3 gap-px border-b border-rule-strong bg-rule">
              {OS_OPS_PLATFORMS.map((platform) => {
                const best = summary.bestOsPass[platform.key];
                const bestNote = leaderNote(best, t.noRecords, locale);
                return (
                  <Stat
                    key={platform.key}
                    label={osOpsT.summaryTopLabels[platform.key]}
                    mobileLabel={platform.label}
                    accent={Boolean(best)}
                    compactMobile
                    value={best ? `${(best.rate * 100).toFixed(1)}%` : "—"}
                    note={bestNote.note}
                    title={bestNote.title}
                  />
                );
              })}
            </dl>
          )}
        </>
      )}
      {summary.tunedCount > 0 && (
        <div
          data-tuning-summary="true"
          className="flex flex-wrap items-center justify-between gap-x-rel-cluster gap-y-rel-tight border-b border-rule-strong bg-paper px-inset-nested py-inset-row-compact-y sm:px-5"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-rel-group gap-y-rel-atomic font-mono text-xs">
            <span className="inline-flex items-center gap-rel-tight text-[11px] tracking-[0.12em] text-ink-3">
              <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-full bg-seal" />
              <span>{t.tunedSummaryLabel}</span>
            </span>
            <span className="text-ink tabular-nums">
              {t.tunedCountNote(summary.tunedCount, summary.exactTunedCount)}
            </span>
            {bestGain && bestGainPctText && (
              <>
                <span aria-hidden="true" className="hidden h-3 w-px bg-rule sm:inline-block" />
                <span className="inline-flex min-w-0 flex-wrap items-center gap-rel-tight text-ink-2">
                  <span className="text-[11px] text-ink-3">
                    {bestGain.answerClass === "exact"
                      ? t.bestExactGainLabel
                      : t.bestTunedGainLabel}
                  </span>
                  <span
                    data-tuning-summary-gain="true"
                    className={cn(
                      "inline-flex h-5 items-center border px-inset-micro-x py-0 text-[11px] leading-4 tabular-nums whitespace-nowrap",
                      tuningGainToneClass(bestGain.answerClass),
                    )}
                  >
                    <span className="optical-trim">{bestGainPctText}</span>
                  </span>
                  <span className="truncate text-ink">{bestGain.label}</span>
                  <span className="text-ink-3">· {bestGainHardware}</span>
                  {bestGain.baseTps !== null && bestGain.tunedTps !== null && (
                    <span className="tabular-nums text-ink-2">
                      · {bestGain.baseTps.toFixed(1)} → {bestGain.tunedTps.toFixed(1)} tok/s
                    </span>
                  )}
                </span>
              </>
            )}
          </div>
          {onSelectTuningFilter && (
            <button
              type="button"
              data-tuning-quick-filter="true"
              aria-pressed={tuningFilterActive}
              onClick={() => onSelectTuningFilter(tuningFilterActive ? "all" : "tuned")}
              className={cn(
                "inline-flex h-7 shrink-0 cursor-pointer items-center border px-inset-micro-x py-0 font-mono text-xs leading-4 transition-colors duration-150",
                tuningFilterActive
                  ? "border-seal bg-seal-tint text-ink"
                  : "border-rule-strong bg-transparent text-ink-2 hover:border-ink hover:text-ink",
              )}
            >
              <span className="optical-trim">
                {tuningFilterActive ? t.filterShowAll : t.filterTunedOnly}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
