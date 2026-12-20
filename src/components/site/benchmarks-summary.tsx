import type { ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksOsOpsMessages } from "@/lib/i18n/messages/benchmarks-os-ops";
import type { BenchmarkSummary } from "@/modules/community/benchmark-rows";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_PLATFORMS, OS_OPS_SUITE } from "@/modules/community/os-ops";

function Stat({
  label,
  mobileLabel,
  value,
  note,
  title,
  accent = false,
  compactMobile = false,
}: {
  label: string;
  mobileLabel?: string;
  value: ReactNode;
  note: ReactNode;
  title?: string;
  accent?: boolean;
  compactMobile?: boolean;
}) {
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
      <p className={`mt-rel-atomic truncate text-ink-2 ${compactMobile ? "text-[11px] sm:text-xs" : "text-xs"}`} title={title}>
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

export function BenchmarksSummaryBar({
  summary,
  suite,
  loading = false,
  locale = DEFAULT_LOCALE,
}: {
  summary: BenchmarkSummary;
  suite?: string;
  loading?: boolean;
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale).summary;
  const osOpsT = getBenchmarksOsOpsMessages(locale);
  const showOsOps = suite === OS_OPS_SUITE;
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

  return (
    <div>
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
    </div>
  );
}
