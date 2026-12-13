import Link from "next/link";

import type { BenchmarkRow, BenchmarkTab } from "@/modules/community/benchmark-rows";
import { formatBytes, formatContext, formatLatency } from "@/modules/community/metric-format";

const DASH = <span className="font-mono text-xs text-ink-3">—</span>;

export function formatDateCell(iso: string): string {
  return iso ? iso.slice(0, 10) : "—";
}

export function PassRateBlock({ row }: { row: BenchmarkRow }) {
  const pct = row.passRate !== null ? Math.min(100, Math.max(0, row.passRate * 100)) : null;
  if (pct === null) return <span className="font-mono text-xs text-ink-3">—</span>;
  return (
    <div className="w-28">
      <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
        <span className="text-sm text-ink">{pct.toFixed(1)}%</span>
        {row.passed !== null && row.total !== null ? (
          <span className="text-[11px] text-ink-3">
            {row.passed}/{row.total}
          </span>
        ) : null}
      </div>
      <div className="mt-1.5 h-[2px] w-full bg-rule">
        <div className="h-full bg-seal" style={{ width: `${pct.toFixed(1)}%` }} />
      </div>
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
      <div className="mt-0.5 text-[11px] text-ink-3">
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
      <div className="mt-0.5 text-[11px] text-ink-3">
        P50{row.latencyP95Ms !== null ? ` · P95 ${formatLatency(row.latencyP95Ms)}` : ""}
      </div>
    </div>
  );
}

export function ResourceBlock({ row }: { row: BenchmarkRow }) {
  if (row.peakMemBytes === null && row.peakGpuMemBytes === null) return DASH;
  return (
    <div className="font-mono tabular-nums">
      <div className="text-sm text-ink">
        {formatBytes(row.peakMemBytes)}
        <span className="ml-1 text-[11px] text-ink-3">内存</span>
      </div>
      {row.peakGpuMemBytes !== null && (
        <div className="text-sm text-ink">
          {formatBytes(row.peakGpuMemBytes)}
          <span className="ml-1 text-[11px] text-ink-3">显存</span>
        </div>
      )}
    </div>
  );
}

export function HardwareBlock({ row }: { row: BenchmarkRow }) {
  const context = formatContext(row.contextSize);
  return (
    <div className="min-w-0">
      <div className="text-sm leading-snug text-ink">{row.hardwareLabel}</div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-mono text-xs text-ink-2">
        <strong className="text-[13px] break-all text-seal">{row.engine}</strong>
        <span>{row.backend}</span>
        {context && <span>{context}</span>}
        {row.reasoningMode === "on" && <span>推理 ON</span>}
      </div>
    </div>
  );
}

export function TrailingBlock({ row, kind }: { row: BenchmarkRow; kind: BenchmarkTab }) {
  if (kind === "official") {
    return <span className="font-mono text-xs tabular-nums text-ink-3">{formatDateCell(row.date)}</span>;
  }
  if (kind === "submissions" && row.submitter) {
    return (
      <Link
        href={`/u?login=${encodeURIComponent(row.submitter)}` as "/u"}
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
            n={row.sampleCount ?? 0} · {row.contributorCount ?? 0} 人
          </span>
        ) : (
          <span className="text-ink-3">匿名贡献者</span>
        )}
      </div>
      <div className="mt-0.5 text-[11px] text-ink-3">{formatDateCell(row.date)}</div>
    </div>
  );
}
