import Link from "next/link";

import { AgentIdentityBadges } from "@/components/site/agent-interaction-cells";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import {
  formatTuningGainPct,
  TuningBadge,
  TuningGainBadge,
} from "@/components/site/benchmarks-tuning-badge";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { MetricBar } from "@/components/ui/metric-bar";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import {
  isUnknownHardware,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import { formatBytes, formatContext, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_SUITE, hasOsOpsScores } from "@/modules/community/os-ops";

const DASH = <span className="font-mono text-xs text-ink-3">—</span>;

export function formatDateCell(iso: string): string {
  return iso ? iso.slice(0, 10) : "—";
}

export function PassRateBlock({
  row,
  showOsBreakdown = false,
  align = "start",
  size = "md",
}: {
  row: BenchmarkRow;
  showOsBreakdown?: boolean;
  align?: "start" | "end";
  size?: "sm" | "md";
}) {
  const isOsOps = row.suite === OS_OPS_SUITE;
  const showOs = showOsBreakdown && (isOsOps || hasOsOpsScores(row.categoryScores));
  if (row.passRate === null && !showOs) {
    return (
      <span
        className={cn(
          "font-mono text-xs text-ink-3",
          align === "end" && "block text-end",
        )}
      >
        —
      </span>
    );
  }
  return (
    <div className={cn(size === "sm" ? "w-24" : "w-28", align === "end" && "ms-auto")}>
      <MetricBar
        rate={row.passRate}
        passed={row.passed}
        total={row.total}
        align={align}
        size={size}
        className="w-full"
      />
      {showOs && (
        <OsInlineBreakdown
          scores={row.categoryScores}
          layout="stacked"
          showEmpty={isOsOps}
          className="mt-rel-tight w-full"
        />
      )}
    </div>
  );
}

export function SpeedBlock({
  row,
  align = "end",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const tuning = row.launchConfig?.tuning;
  const hasGain = formatTuningGainPct(tuning?.gain_pct) !== null;
  const baseTps = tuning?.base_tps;
  const targetTps = tuning?.tuned_tps ?? row.speed;
  const hasComparison =
    baseTps !== undefined &&
    Number.isFinite(baseTps) &&
    targetTps !== null &&
    Number.isFinite(targetTps);
  if (row.speed === null && !hasGain && !hasComparison) return DASH;
  const metricLabel = row.speedMetric === "output_tps" ? "output" : "decode";
  const secondary =
    row.speedMetric === "decode_tps" && row.outputTps !== null
      ? `output ${row.outputTps.toFixed(1)}`
      : row.speedMetric === "output_tps" && row.decodeTps !== null
        ? `decode ${row.decodeTps.toFixed(1)}`
        : null;
  return (
    <div className={cn("font-mono tabular-nums", align === "end" && "text-end")}>
      <div
        className={cn(
          "flex flex-wrap items-center gap-rel-atomic",
          align === "end" && "justify-end",
        )}
      >
        {tuning && hasGain && <TuningGainBadge tuning={tuning} locale={locale} />}
        {row.speed !== null ? (
          <span className="text-sm text-ink">
            {row.speed.toFixed(1)}
            <span className="ms-1 text-[11px] text-ink-3">tok/s</span>
          </span>
        ) : (
          <span className="text-xs text-ink-3">—</span>
        )}
      </div>
      {hasComparison ? (
        <div
          data-tuning-speed-compare="true"
          className={cn(
            "mt-rel-atomic flex flex-wrap items-center gap-rel-atomic text-[11px] text-ink-2",
            align === "end" && "justify-end",
          )}
        >
          <span className="text-ink-3 line-through">{baseTps.toFixed(1)}</span>
          <span aria-hidden="true" className="text-ink-3">
            →
          </span>
          <span>{targetTps.toFixed(1)}</span>
          {row.speed !== null && (
            <span className="text-ink-3">
              · {metricLabel}
              {row.speedRange ? ` · ${row.speedRange}` : ""}
            </span>
          )}
        </div>
      ) : (
        row.speed !== null && (
          <div className="mt-rel-atomic text-[11px] text-ink-3">
            {metricLabel}
            {row.speedRange ? ` · ${row.speedRange}` : ""}
          </div>
        )
      )}
      {secondary && <div className="text-[11px] text-ink-3">{secondary}</div>}
    </div>
  );
}

export function LatencyBlock({ row }: { row: BenchmarkRow }) {
  if (row.latencyP50Ms !== null) {
    return (
      <div className="font-mono tabular-nums">
        <div className="text-sm text-ink">{formatLatency(row.latencyP50Ms)}</div>
        <div className="mt-rel-atomic text-[11px] text-ink-3">
          P50{row.latencyP95Ms !== null ? ` · P95 ${formatLatency(row.latencyP95Ms)}` : ""}
        </div>
      </div>
    );
  }
  if (row.latencyP95Ms !== null) {
    return (
      <div className="font-mono tabular-nums">
        <div className="text-sm text-ink">{formatLatency(row.latencyP95Ms)}</div>
        <div className="mt-rel-atomic text-[11px] text-ink-3">P95</div>
      </div>
    );
  }
  return DASH;
}

export function ResourceBlock({
  row,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  locale?: Locale;
}) {
  if (row.peakMemBytes === null && row.peakGpuMemBytes === null) return DASH;
  const t = getBenchmarksMessages(locale).cells;
  return (
    <div className="font-mono tabular-nums">
      <div className="text-sm text-ink">
        {formatBytes(row.peakMemBytes)}
        <span className="ms-1 text-[11px] text-ink-3">{t.ram}</span>
      </div>
      {row.peakGpuMemBytes !== null && (
        <div className="text-sm text-ink">
          {formatBytes(row.peakGpuMemBytes)}
          <span className="ms-1 text-[11px] text-ink-3">{t.vram}</span>
        </div>
      )}
    </div>
  );
}

export function HardwareBlock({
  row,
  showSuiteTag = true,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  showSuiteTag?: boolean;
  locale?: Locale;
}) {
  const context =
    row.suite === AGENT_INTERACTION_SUITE && row.agentMetrics
      ? null
      : formatContext(row.contextSize);
  const messages = getBenchmarksMessages(locale);
  const t = messages.cells;
  const unknownHardware = isUnknownHardware(row.hardwareKey, row.hardwareLabel);
  const showNonCoreSuite = showSuiteTag && Boolean(row.suite) && row.suite !== "zh-core";
  return (
    <div className="min-w-0">
      {unknownHardware ? (
        <div title={messages.hardware.unknownNote}>
          <div className="flex flex-wrap items-center gap-rel-atomic">
            <span className="inline-flex items-center gap-rel-tight font-mono text-xs text-amber">
              <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-full bg-amber" />
              <span>{messages.hardware.unknownLabel}</span>
            </span>
          </div>
          <p className="mt-rel-atomic text-[11px] leading-snug text-ink-3">
            {messages.hardware.unknownNote}
          </p>
        </div>
      ) : (
        <div className="text-sm leading-snug text-ink">{row.hardwareLabel}</div>
      )}
      <div className="mt-rel-atomic flex flex-wrap items-center gap-x-rel-tight gap-y-rel-atomic font-mono text-xs text-ink-2">
        <EngineInline engine={row.engine} strong className="text-[13px] break-all" />
        <span>{row.backend}</span>
        {row.agentId && (
          <AgentIdentityBadges
            agentId={row.agentId}
            protocolMode={row.agentMetrics?.protocol_mode}
            locale={locale}
          />
        )}
        {context && <span>{context}</span>}
        {row.reasoningMode === "on" && <span>{t.reasoningOn}</span>}
        {row.launchConfig?.tuning && (
          <TuningBadge
            tuning={row.launchConfig.tuning}
            compact={formatTuningGainPct(row.launchConfig.tuning.gain_pct) !== null}
            locale={locale}
          />
        )}
        <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
        {showNonCoreSuite && (
          <span className="inline-flex items-center gap-rel-atomic text-[11px] text-ink-3">
            <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-full bg-ink-3/60" />
            <span>{row.suite}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function TrailingBlock({
  row,
  kind,
  align = "start",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale).cells;
  if (kind === "official") {
    return <span className="font-mono text-xs tabular-nums text-ink-3">{formatDateCell(row.date)}</span>;
  }
  if (kind === "submissions" && row.submitter) {
    return (
      <Link
        href={asRoute(localizePath(`/u?login=${encodeURIComponent(row.submitter)}`, locale))}
        className={cn(
          "group inline-flex max-w-full items-center gap-2 font-mono whitespace-normal text-seal no-underline",
          align === "end" && "flex-row-reverse text-end",
        )}
      >
        <span
          aria-hidden
          className="relative grid size-8 shrink-0 place-items-center border border-rule bg-surface-subtle text-sm group-hover:border-seal"
        >
          {row.submitter[0].toUpperCase()}
          {row.submitterAvatarUrl && (
            <img
              src={row.submitterAvatarUrl}
              alt=""
              width={32}
              height={32}
              loading="lazy"
              onError={(event) => {
                event.currentTarget.hidden = true;
              }}
              className="absolute inset-0 size-full object-cover"
            />
          )}
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] break-all group-hover:underline">@{row.submitter}</span>
          <span className="block text-[11px] whitespace-nowrap tabular-nums text-ink-3">
            {formatDateCell(row.date)}
          </span>
        </span>
      </Link>
    );
  }
  return (
    <div className={cn("font-mono tabular-nums", align === "end" && "text-end")}>
      <div className="text-xs">
        {kind === "aggregates" ? (
          <span className="text-seal">
            {t.aggregateSamples(row.sampleCount ?? 0, row.contributorCount ?? 0)}
          </span>
        ) : (
          <span className="text-ink-3">{t.anonymousContributor}</span>
        )}
      </div>
      <div className="mt-rel-atomic text-[11px] text-ink-3">{formatDateCell(row.date)}</div>
    </div>
  );
}
