import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  isUnknownHardware,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import type { CategoryScoreDisplay, CategoryScoresDisplayMap } from "@/modules/community/os-ops";

const KNOWN_CATEGORY_ORDER = [
  "instruction",
  "extraction",
  "qa",
  "math",
  "classification",
  "structured",
  "os_windows",
  "os_linux",
  "os_macos",
] as const;

const KNOWN_CATEGORY_RANK = new Map<string, number>(
  KNOWN_CATEGORY_ORDER.map((key, index) => [key, index]),
);

const ISO_DATETIME_RE =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})$/;

interface ConditionItem {
  key: string;
  label: string;
  value: string;
  note?: string;
  breakAll?: boolean;
  tone?: "default" | "amber";
}

interface OrderedCategoryEntry {
  key: string;
  label: string;
  score: CategoryScoreDisplay;
}

function clampPercent(rate: number): number {
  return Math.min(100, Math.max(0, rate * 100));
}

export function formatDetailContext(tokens: number | null): string | null {
  if (tokens === null || !Number.isFinite(tokens) || tokens <= 0) return null;
  const exact = `${tokens.toLocaleString("en-US")} tokens`;
  if (tokens >= 1024 && tokens % 1024 === 0) {
    return `${tokens / 1024}K (${exact})`;
  }
  return exact;
}

export function formatDetailDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dt = ISO_DATETIME_RE.exec(trimmed);
  if (dt) return `${dt[1]} ${dt[2]}`;
  const dateOnly = ISO_DATE_RE.exec(trimmed);
  if (dateOnly) return dateOnly[1];
  return trimmed;
}

function formatFallbackCategoryLabel(key: string): string {
  return key
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function orderedCategoryEntries(
  scores: CategoryScoresDisplayMap | null,
  labels: Record<string, string>,
): OrderedCategoryEntry[] {
  if (!scores) return [];
  const valid: Array<[string, CategoryScoreDisplay]> = [];
  for (const [key, value] of Object.entries(scores)) {
    if (!value || !Number.isFinite(value.passRate)) continue;
    valid.push([key, value]);
  }
  valid.sort(([a], [b]) => {
    const rankA = KNOWN_CATEGORY_RANK.get(a);
    const rankB = KNOWN_CATEGORY_RANK.get(b);
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return a.localeCompare(b);
  });
  return valid.map(([key, score]) => ({
    key,
    label: Object.prototype.hasOwnProperty.call(labels, key)
      ? labels[key]!
      : formatFallbackCategoryLabel(key),
    score,
  }));
}

export function BenchmarkRowDetail({
  row,
  kind,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  locale?: Locale;
}) {
  const messages = getBenchmarksMessages(locale);
  const t = messages.rowDetail;

  const conditions: ConditionItem[] = [];

  const suiteBundle = [row.suite.trim(), row.bundleVersion.trim()].filter(Boolean).join(" · ");
  if (suiteBundle) {
    conditions.push({ key: "suite", label: t.suiteBundleLabel, value: suiteBundle });
  }

  const scorer = row.scorerVersion?.trim();
  if (scorer) {
    conditions.push({ key: "scorer", label: t.scorerLabel, value: scorer });
  }

  const engineBackend = [row.engine.trim(), row.backend.trim()].filter(Boolean).join(" / ");
  if (engineBackend) {
    conditions.push({ key: "engine", label: t.engineBackendLabel, value: engineBackend });
  }

  conditions.push({
    key: "reasoning",
    label: t.reasoningLabel,
    value: row.reasoningMode === "on" ? t.reasoningOn : t.reasoningOff,
  });

  const context = formatDetailContext(row.contextSize);
  if (context) {
    conditions.push({ key: "context", label: t.contextLabel, value: context });
  }

  const speedParts: string[] = [];
  if (row.decodeTps !== null) {
    speedParts.push(`${t.decodePrefix} ${row.decodeTps.toFixed(1)} tok/s`);
  }
  if (row.outputTps !== null) {
    speedParts.push(`${t.outputPrefix} ${row.outputTps.toFixed(1)} tok/s`);
  }
  if (speedParts.length === 0 && row.speed !== null) {
    speedParts.push(`${row.speed.toFixed(1)} tok/s`);
  }
  if (row.speedRange) {
    speedParts.push(`${t.iqrPrefix} ${row.speedRange} tok/s`);
  }
  if (speedParts.length > 0) {
    conditions.push({
      key: "speed",
      label: t.speedLabel,
      value: speedParts.join(" · "),
      note: row.speedMetric ? t.primaryMetric(row.speedMetric) : undefined,
    });
  }

  const latencyParts: string[] = [];
  if (row.latencyP50Ms !== null) {
    latencyParts.push(`P50 ${formatLatency(row.latencyP50Ms)}`);
  }
  if (row.latencyP95Ms !== null) {
    latencyParts.push(`P95 ${formatLatency(row.latencyP95Ms)}`);
  }
  if (latencyParts.length > 0) {
    conditions.push({
      key: "latency",
      label: t.latencyLabel,
      value: latencyParts.join(" · "),
    });
  }

  const memoryParts: string[] = [];
  if (row.peakMemBytes !== null) {
    memoryParts.push(`${t.ramPrefix} ${formatBytes(row.peakMemBytes)}`);
  }
  if (row.peakGpuMemBytes !== null) {
    memoryParts.push(`${t.vramPrefix} ${formatBytes(row.peakGpuMemBytes)}`);
  }
  if (memoryParts.length > 0) {
    conditions.push({
      key: "memory",
      label: t.memoryLabel,
      value: memoryParts.join(" · "),
    });
  }

  const unknownHardware = isUnknownHardware(row.hardwareKey, row.hardwareLabel);
  const hardware = formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale);
  if (hardware) {
    conditions.push({
      key: "hardware",
      label: t.hardwareLabel,
      value: hardware,
      note: unknownHardware ? messages.hardware.unknownNote : undefined,
      tone: unknownHardware ? "amber" : "default",
    });
  }

  const artifactId = row.artifactId.trim();
  if (artifactId) {
    conditions.push({
      key: "artifact",
      label: t.artifactIdLabel,
      value: artifactId,
      breakAll: true,
    });
  }

  if (row.sampleCount !== null) {
    conditions.push({
      key: "samples",
      label: t.samplesLabel,
      value: messages.cells.aggregateSamples(row.sampleCount, row.contributorCount ?? 0),
    });
  }

  const formattedDate = formatDetailDate(row.date);
  if (formattedDate) {
    conditions.push({
      key: "date",
      label: t.dateLabels[kind],
      value: formattedDate,
    });
  }

  const categories = orderedCategoryEntries(row.categoryScores, t.categoryLabels);

  return (
    <div className="space-y-4">
      <div>
        <p className="token-label text-ink-3">{t.conditionsHeading}</p>
        <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 min-[420px]:grid-cols-2 @min-[46rem]:grid-cols-3 @min-[64rem]:grid-cols-4">
          {conditions.map((item) => (
            <div
              key={item.key}
              className={`min-w-0 border-l pl-3 ${
                item.tone === "amber" ? "border-amber/60" : "border-rule"
              }`}
            >
              <dt className="font-mono text-[11px] tracking-[0.06em] text-ink-3">{item.label}</dt>
              <dd
                className={`mt-1 font-mono text-xs tabular-nums ${
                  item.tone === "amber" ? "text-ink-2" : "text-ink"
                } ${item.breakAll ? "break-all" : "break-words"}`}
              >
                {item.value}
              </dd>
              {item.note && (
                <dd className="mt-1 font-mono text-[11px] text-ink-3">{item.note}</dd>
              )}
            </div>
          ))}
        </dl>
      </div>

      {categories.length > 0 && (
        <div className="border-t border-rule pt-4">
          <p className="token-label text-ink-3">{t.categoriesHeading}</p>
          <dl className="mt-2 grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-3 @min-[64rem]:grid-cols-6">
            {categories.map(({ key, label, score }) => {
              const pct = clampPercent(score.passRate);
              return (
                <div key={key} className="min-w-0 border border-rule px-3 py-2">
                  <dt className="truncate font-mono text-[11px] tracking-[0.04em] text-ink-2">
                    {label}
                  </dt>
                  <dd className="mt-1">
                    <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <span className="text-sm text-ink">{pct.toFixed(1)}%</span>
                      {score.passed !== null && score.total !== null ? (
                        <span className="text-[11px] text-ink-3">
                          {score.passed}/{score.total}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 h-[2px] w-full bg-rule">
                      <div className="h-full bg-seal" style={{ width: `${pct.toFixed(1)}%` }} />
                    </div>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      )}

      <p className="border-t border-rule pt-3 text-xs leading-relaxed text-pretty text-ink-3">
        {t.summaryBoundaryNote}
      </p>
    </div>
  );
}
