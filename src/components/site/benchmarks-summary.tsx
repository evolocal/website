import type { ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import type { BenchmarkSummary } from "@/modules/community/benchmark-rows";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";

function Stat({
  label,
  value,
  note,
  title,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
  title?: string;
  accent?: boolean;
}) {
  return (
    <div className="min-w-0 bg-paper px-inset-nested py-inset-nested sm:px-5">
      <dt className="font-mono text-[11px] tracking-[0.12em] text-ink-3">{label}</dt>
      <dd className={`mt-rel-tight font-mono text-2xl tabular-nums ${accent ? "text-seal" : "text-ink"}`}>{value}</dd>
      <p className="mt-rel-atomic truncate text-xs text-ink-2" title={title}>
        {note}
      </p>
    </div>
  );
}

function leaderNote(entry: { label: string; hardware: string } | null, emptyText: string) {
  if (!entry) return { note: emptyText, title: undefined };
  return {
    note: (
      <>
        {entry.label}
        <span className="text-ink-3"> · {entry.hardware}</span>
      </>
    ),
    title: `${entry.label} · ${entry.hardware}`,
  };
}

function Unit({ children }: { children: ReactNode }) {
  return <span className="ml-1 text-xs text-ink-3">{children}</span>;
}

export function BenchmarksSummaryBar({
  summary,
  locale = DEFAULT_LOCALE,
}: {
  summary: BenchmarkSummary;
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale).summary;
  const pass = leaderNote(summary.bestPass, t.noRecords);
  const speed = leaderNote(summary.bestSpeed, t.noRecords);
  const memory = leaderNote(summary.lowestMemory, t.noRecords);
  const latency = leaderNote(summary.bestLatency, t.noRecords);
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
  const modelsNote = t.modelsNote(summary.hardwareCount, summary.engineCount, summary.quantCount);

  return (
    <dl className="grid grid-cols-2 gap-px border-y border-rule-strong bg-rule sm:grid-cols-3 xl:grid-cols-6">
      <Stat
        label={t.totalRunsLabel}
        value={summary.totalRuns}
        note={t.totalRunsNote(summary.officialCount, summary.communityCount)}
      />
      <Stat
        label={t.modelsLabel}
        value={summary.modelCount}
        note={modelsNote}
        title={modelsNote}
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
  );
}
