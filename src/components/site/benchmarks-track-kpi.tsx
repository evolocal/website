import type { ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { filterQualityFloorRows } from "@/modules/community/benchmark-quality-floor";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import { formatLatency } from "@/modules/community/metric-format";

interface KpiItem {
  label: string;
  value: ReactNode;
  note: string;
  accent?: boolean;
}

function bestRow(
  rows: readonly UnifiedBenchmarkRow[],
  getter: (row: UnifiedBenchmarkRow) => number | null,
  mode: "max" | "min" = "max",
): { row: UnifiedBenchmarkRow; value: number } | null {
  let best: { row: UnifiedBenchmarkRow; value: number } | null = null;
  for (const row of rows) {
    const val = getter(row);
    if (val === null || !Number.isFinite(val)) continue;
    if (!best || (mode === "max" ? val > best.value : val < best.value)) {
      best = { row, value: val };
    }
  }
  return best;
}

function rowNote(row: UnifiedBenchmarkRow, locale: Locale): string {
  return `${modelLabel(row)} · ${formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}`;
}

export function BenchmarksTrackKpiStrip({
  track,
  rows,
  locale = DEFAULT_LOCALE,
}: {
  track: ScoredTrackSlug;
  rows: readonly UnifiedBenchmarkRow[];
  locale?: Locale;
}) {
  const t = getBenchmarksHubMessages(locale);
  const kpi = t.kpi;
  const emptyNote = locale === "zh" ? "暂无记录" : "No records";
  const modelCount = new Set(rows.map((r) => r.artifactId)).size;

  let items: KpiItem[];

  if (track === "vision") {
    const overall = bestRow(rows, (r) => r.passRate);
    const ocr = bestRow(rows, (r) => r.categoryScores?.vision_ocr?.passRate ?? null);
    const chart = bestRow(rows, (r) => r.categoryScores?.vision_chart?.passRate ?? null);
    const spatial = bestRow(rows, (r) => r.categoryScores?.vision_spatial?.passRate ?? null);
    items = [
      {
        label: kpi.visionOverall,
        value: overall ? `${(overall.value * 100).toFixed(1)}%` : "—",
        note: overall ? rowNote(overall.row, locale) : emptyNote,
        accent: true,
      },
      {
        label: kpi.visionOcr,
        value: ocr ? `${(ocr.value * 100).toFixed(1)}%` : "—",
        note: ocr ? rowNote(ocr.row, locale) : emptyNote,
      },
      {
        label: kpi.visionChart,
        value: chart ? `${(chart.value * 100).toFixed(1)}%` : "—",
        note: chart ? rowNote(chart.row, locale) : emptyNote,
      },
      {
        label: kpi.visionSpatial,
        value: spatial ? `${(spatial.value * 100).toFixed(1)}%` : "—",
        note: spatial ? rowNote(spatial.row, locale) : emptyNote,
      },
    ];
  } else if (track === "os-ops") {
    const overall = bestRow(rows, (r) => r.passRate);
    const win = bestRow(rows, (r) => r.categoryScores?.os_windows?.passRate ?? null);
    const linux = bestRow(rows, (r) => r.categoryScores?.os_linux?.passRate ?? null);
    const macos = bestRow(rows, (r) => r.categoryScores?.os_macos?.passRate ?? null);
    items = [
      {
        label: kpi.osOverall,
        value: overall ? `${(overall.value * 100).toFixed(1)}%` : "—",
        note: overall ? rowNote(overall.row, locale) : emptyNote,
        accent: true,
      },
      {
        label: kpi.osWin,
        value: win ? `${(win.value * 100).toFixed(1)}%` : "—",
        note: win ? rowNote(win.row, locale) : emptyNote,
      },
      {
        label: kpi.osLinux,
        value: linux ? `${(linux.value * 100).toFixed(1)}%` : "—",
        note: linux ? rowNote(linux.row, locale) : emptyNote,
      },
      {
        label: kpi.osMac,
        value: macos ? `${(macos.value * 100).toFixed(1)}%` : "—",
        note: macos ? rowNote(macos.row, locale) : emptyNote,
      },
    ];
  } else if (track === "agent") {
    const prefill = bestRow(rows, (r) => r.agentMetrics?.cold_prefill_tps ?? null);
    const warm = bestRow(rows, (r) => r.agentMetrics?.warm_ttft_p50_ms ?? null, "min");
    const decode = bestRow(
      rows,
      (r) => r.agentMetrics?.decode_tps_median ?? r.decodeTps ?? r.speed,
    );
    const cache = bestRow(rows, (r) => r.agentMetrics?.cache_hit_rate ?? null);
    items = [
      {
        label: kpi.agentPrefill,
        value: prefill ? (
          <>
            {prefill.value.toFixed(0)}
            <span className="ms-1 text-xs text-ink-3">tok/s</span>
          </>
        ) : (
          "—"
        ),
        note: prefill ? rowNote(prefill.row, locale) : emptyNote,
        accent: true,
      },
      {
        label: kpi.agentWarm,
        value: warm ? formatLatency(warm.value) : "—",
        note: warm ? rowNote(warm.row, locale) : emptyNote,
      },
      {
        label: kpi.agentDecode,
        value: decode ? (
          <>
            {decode.value.toFixed(1)}
            <span className="ms-1 text-xs text-ink-3">tok/s</span>
          </>
        ) : (
          "—"
        ),
        note: decode ? rowNote(decode.row, locale) : emptyNote,
      },
      {
        label: kpi.agentCache,
        value: cache ? `${(cache.value * 100).toFixed(1)}%` : "—",
        note: cache ? rowNote(cache.row, locale) : emptyNote,
      },
    ];
  } else {
    const qualified = filterQualityFloorRows(rows).rows;
    const pass = bestRow(rows, (r) => r.passRate);
    const speed = bestRow(qualified, (r) => r.speed);
    const tuning = bestRow(qualified, (r) => r.launchConfig?.tuning?.gain_pct ?? null);
    items = [
      {
        label: kpi.trackRuns,
        value: rows.length,
        note: `${t.overview.modelsCount(modelCount)} · ${t.tracks[track].code}`,
      },
      {
        label: kpi.bestPass,
        value: pass ? `${(pass.value * 100).toFixed(1)}%` : "—",
        note: pass ? rowNote(pass.row, locale) : emptyNote,
        accent: true,
      },
      {
        label: kpi.bestSpeed,
        value: speed ? (
          <>
            {speed.value.toFixed(1)}
            <span className="ms-1 text-xs text-ink-3">tok/s</span>
          </>
        ) : (
          "—"
        ),
        note: speed ? rowNote(speed.row, locale) : emptyNote,
      },
      {
        label: kpi.bestTuning,
        value: tuning ? `+${tuning.value.toFixed(1)}%` : "—",
        note: tuning ? rowNote(tuning.row, locale) : emptyNote,
      },
    ];
  }

  return (
    <dl
      data-track-kpi-strip={track}
      className="grid grid-cols-2 gap-px border-y border-rule-strong bg-rule lg:grid-cols-4"
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0 bg-paper px-4 py-3">
          <dt className="truncate font-mono text-[11px] tracking-[0.12em] text-ink-3">
            {item.label}
          </dt>
          <dd
            className={`mt-1 flex items-baseline font-mono text-2xl leading-8 tabular-nums ${item.accent ? "text-seal" : "text-ink"}`}
          >
            {item.value}
          </dd>
          <p className="mt-1 truncate text-xs text-ink-2" title={item.note}>
            {item.note}
          </p>
        </div>
      ))}
    </dl>
  );
}
