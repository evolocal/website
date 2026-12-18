import Link from "next/link";

import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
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
}: {
  row: BenchmarkRow;
  showOsBreakdown?: boolean;
}) {
  const pct = row.passRate !== null ? Math.min(100, Math.max(0, row.passRate * 100)) : null;
  const isOsOps = row.suite === OS_OPS_SUITE;
  const showOs = showOsBreakdown && (isOsOps || hasOsOpsScores(row.categoryScores));
  if (pct === null && !showOs) return <span className="font-mono text-xs text-ink-3">—</span>;
  return (
    <div className="w-28">
      {pct !== null ? (
        <div>
          <div className="flex items-baseline gap-rel-tight font-mono tabular-nums">
            <span className="text-sm text-ink">{pct.toFixed(1)}%</span>
            {row.passed !== null && row.total !== null ? (
              <span className="text-[11px] text-ink-3">
                {row.passed}/{row.total}
              </span>
            ) : null}
          </div>
          <div className="mt-rel-tight h-[2px] w-full bg-rule">
            <div className="h-full bg-seal" style={{ width: `${pct.toFixed(1)}%` }} />
          </div>
        </div>
      ) : (
        <span className="font-mono text-xs text-ink-3">—</span>
      )}
      {showOs && (
        <OsInlineBreakdown
          scores={row.categoryScores}
          layout="stacked"
          showEmpty={isOsOps}
          className="mt-rel-tight"
        />
      )}
    </div>
  );
}

export function SpeedBlock({ row }: { row: BenchmarkRow }) {
  if (row.speed === null) return DASH;
  const secondary =
    row.speedMetric === "decode_tps" && row.outputTps !== null
      ? `output ${row.outputTps.toFixed(1)}`
      : row.speedMetric === "output_tps" && row.decodeTps !== null
        ? `decode ${row.decodeTps.toFixed(1)}`
        : null;
  return (
    <div className="font-mono tabular-nums">
      <div className="text-sm text-ink">
        {row.speed.toFixed(1)}
        <span className="ml-1 text-[11px] text-ink-3">tok/s</span>
      </div>
      <div className="mt-rel-atomic text-[11px] text-ink-3">
        {row.speedMetric === "output_tps" ? "output" : "decode"}
        {row.speedRange ? ` · ${row.speedRange}` : ""}
      </div>
      {secondary && <div className="text-[11px] text-ink-3">{secondary}</div>}
    </div>
  );
}

export function LatencyBlock({ row }: { row: BenchmarkRow }) {
  if (row.latencyP50Ms === null) return DASH;
  return (
    <div className="font-mono tabular-nums">
      <div className="text-sm text-ink">{formatLatency(row.latencyP50Ms)}</div>
      <div className="mt-rel-atomic text-[11px] text-ink-3">
        P50{row.latencyP95Ms !== null ? ` · P95 ${formatLatency(row.latencyP95Ms)}` : ""}
      </div>
    </div>
  );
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
        <span className="ml-1 text-[11px] text-ink-3">{t.ram}</span>
      </div>
      {row.peakGpuMemBytes !== null && (
        <div className="text-sm text-ink">
          {formatBytes(row.peakGpuMemBytes)}
          <span className="ml-1 text-[11px] text-ink-3">{t.vram}</span>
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
  const context = formatContext(row.contextSize);
  const messages = getBenchmarksMessages(locale);
  const t = messages.cells;
  const unknownHardware = isUnknownHardware(row.hardwareKey, row.hardwareLabel);
  const showNonCoreSuite = showSuiteTag && Boolean(row.suite) && row.suite !== "zh-core";
  return (
    <div className="min-w-0">
      {unknownHardware ? (
        <div title={messages.hardware.unknownNote}>
          <div className="flex flex-wrap items-center gap-rel-atomic">
            <span className="border border-amber/60 px-inset-micro-tight-x font-mono text-xs text-ink-2">
              {messages.hardware.unknownLabel}
            </span>
          </div>
          <p className="mt-rel-atomic text-[11px] leading-snug text-ink-3">
            {messages.hardware.unknownNote}
          </p>
        </div>
      ) : (
        <div className="text-sm leading-snug text-ink">{row.hardwareLabel}</div>
      )}
      <div className="mt-rel-atomic flex flex-wrap items-baseline gap-x-rel-tight gap-y-rel-atomic font-mono text-xs text-ink-2">
        <strong className="text-[13px] break-all text-seal">{row.engine}</strong>
        <span>{row.backend}</span>
        {context && <span>{context}</span>}
        {row.reasoningMode === "on" && <span>{t.reasoningOn}</span>}
        {showNonCoreSuite && (
          <span className="border border-rule px-inset-micro-tight-x text-[11px] text-ink-3">
            {row.suite}
          </span>
        )}
      </div>
    </div>
  );
}

export function TrailingBlock({
  row,
  kind,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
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
        className="group inline-flex max-w-full items-center gap-2 font-mono whitespace-normal text-seal no-underline"
      >
        <span
          aria-hidden
          className="relative grid size-8 shrink-0 place-items-center border border-rule bg-seal-tint text-sm group-hover:border-seal"
        >
          {row.submitter[0].toUpperCase()}
          {row.submitterAvatarUrl && (
            /* eslint-disable-next-line @next/next/no-img-element */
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
          <span className="block text-[11px] whitespace-nowrap text-ink-3">{formatDateCell(row.date)}</span>
        </span>
      </Link>
    );
  }
  return (
    <div className="font-mono tabular-nums">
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
