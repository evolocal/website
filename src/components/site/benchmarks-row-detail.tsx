import { AgentRowDetailSection } from "@/components/site/agent-interaction-detail";
import { EngineLogo } from "@/components/site/benchmarks-engine-logo";
import { BenchmarkLaunchBar } from "@/components/site/benchmarks-launch-bar";
import {
  hasMemoryOverride,
  MemoryOverrideBadge,
} from "@/components/site/benchmarks-memory-override-badge";
import {
  BaseModelOriginInline,
  ModelOrgLogo,
} from "@/components/site/benchmarks-model-cells";
import { ModelSecurityBanner } from "@/components/site/model-security-banner";
import { FactGrid, type FactItemData } from "@/components/ui/fact-grid";
import { MetricBar } from "@/components/ui/metric-bar";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  isUnknownHardware,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";
import {
  matchBlockedRowAdvisory,
  type ModelSecurityPolicy,
} from "@/modules/community/model-security";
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
  "vision_ocr",
  "vision_chart",
  "vision_struct",
  "vision_spatial",
  "vision_dev_multi",
] as const;

const KNOWN_CATEGORY_RANK = new Map<string, number>(
  KNOWN_CATEGORY_ORDER.map((key, index) => [key, index]),
);

const ISO_DATETIME_RE =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})$/;

interface OrderedCategoryEntry {
  key: string;
  label: string;
  score: CategoryScoreDisplay;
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
  return valid.map(([key, score]) => {
    const knownLabel = Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : undefined;
    return {
      key,
      label: knownLabel !== undefined ? knownLabel : formatFallbackCategoryLabel(key),
      score,
    };
  });
}

function renderMetricParts(parts: readonly string[]) {
  if (parts.length <= 1) {
    return <span className="whitespace-nowrap">{parts[0]}</span>;
  }
  return (
    <span>
      {parts.map((part, idx) => (
        <span key={part}>
          {idx > 0 ? " · " : null}
          <span className="whitespace-nowrap">{part}</span>
        </span>
      ))}
    </span>
  );
}

export function BenchmarkRowDetail({
  row,
  kind,
  mode = "full",
  locale = DEFAULT_LOCALE,
  securityPolicy,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  mode?: "full" | "incremental";
  locale?: Locale;
  securityPolicy?: ModelSecurityPolicy | null;
}) {
  const messages = getBenchmarksMessages(locale);
  const t = messages.rowDetail;
  const incremental = mode === "incremental";
  const blockedAdvisory = matchBlockedRowAdvisory(row, securityPolicy);

  const conditions: FactItemData[] = [];

  const suiteBundle = [row.suite.trim(), row.bundleVersion.trim()].filter(Boolean).join(" · ");
  if (suiteBundle) {
    conditions.push({ key: "suite", label: t.suiteBundleLabel, value: suiteBundle, mono: true });
  }

  const scorer = row.scorerVersion?.trim();
  if (scorer) {
    conditions.push({ key: "scorer", label: t.scorerLabel, value: scorer, mono: true });
  }

  if (!incremental) {
    const engineBackend = [row.engine.trim(), row.backend.trim()].filter(Boolean).join(" / ");
    if (engineBackend) {
      conditions.push({
        key: "engine",
        label: t.engineBackendLabel,
        value: (
          <span className="inline-flex items-center gap-rel-atomic">
            <EngineLogo engine={row.engine} size="xs" />
            <span>{engineBackend}</span>
          </span>
        ),
        mono: true,
      });
    }
  }

  conditions.push({
    key: "reasoning",
    label: t.reasoningLabel,
    value: row.reasoningMode === "on" ? t.reasoningOn : t.reasoningOff,
    mono: true,
  });

  const context = formatDetailContext(row.contextSize);
  if (context) {
    conditions.push({ key: "context", label: t.contextLabel, value: context, mono: true });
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
      value: renderMetricParts(speedParts),
      hint: row.speedMetric ? t.primaryMetric(row.speedMetric) : undefined,
      mono: true,
    });
  }

  if (!incremental) {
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
        value: renderMetricParts(latencyParts),
        mono: true,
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
        value: renderMetricParts(memoryParts),
        mono: true,
      });
    }
  }

  if (hasMemoryOverride(row.launchConfig)) {
    conditions.push({
      key: "memory_override",
      label: messages.memoryOverride.detailLabel,
      value: <MemoryOverrideBadge launchConfig={row.launchConfig} locale={locale} />,
      hint: messages.memoryOverride.tooltip,
      tone: "amber",
      mono: true,
    });
  }

  const unknownHardware = isUnknownHardware(row.hardwareKey, row.hardwareLabel);
  if (!incremental || unknownHardware) {
    const hardware = formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale);
    if (hardware) {
      conditions.push({
        key: "hardware",
        label: t.hardwareLabel,
        value: hardware,
        hint: unknownHardware ? messages.hardware.unknownNote : undefined,
        tone: unknownHardware ? "amber" : "default",
        mono: true,
      });
    }
  }

  const identity = resolveModelPublishingIdentity({
    title: row.meta?.title || row.artifactId,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    baseModel: row.meta?.base_model,
    sources: row.meta?.sources,
  });

  if (identity.org) {
    conditions.push({
      key: "publisher",
      label: t.publisherLabel,
      value: (
        <span className="inline-flex items-center gap-rel-atomic">
          <ModelOrgLogo org={identity.org} size="xs" />
          <span className="break-all">{identity.org}</span>
        </span>
      ),
      mono: true,
    });
  }

  if (identity.derived) {
    conditions.push({
      key: "derived_from",
      label: t.derivedFromLabel,
      value: <BaseModelOriginInline origin={identity.derived} locale={locale} valueOnly />,
      mono: true,
    });
  }

  const artifactId = row.artifactId.trim();
  if (artifactId) {
    conditions.push({
      key: "artifact",
      label: t.artifactIdLabel,
      value: <span className="break-all">{artifactId}</span>,
      mono: true,
    });
  }

  if (!incremental && row.sampleCount !== null) {
    conditions.push({
      key: "samples",
      label: t.samplesLabel,
      value: messages.cells.aggregateSamples(row.sampleCount, row.contributorCount ?? 0),
      mono: true,
    });
  }

  const formattedDate = formatDetailDate(row.date);
  if (formattedDate) {
    conditions.push({
      key: "date",
      label: t.dateLabels[kind],
      value: formattedDate,
      mono: true,
    });
  }

  const categories = orderedCategoryEntries(row.categoryScores, t.categoryLabels);

  return (
    <div className="@container space-y-rel-cluster">
      {blockedAdvisory && (
        <ModelSecurityBanner advisory={blockedAdvisory} locale={locale} />
      )}
      <div>
        <p className="token-label text-ink-3">{t.conditionsHeading}</p>
        <FactGrid
          items={conditions}
          columns={3}
          density="compact"
          className="mt-rel-tight"
          listClassName="@min-[52rem]:grid-cols-4"
        />
      </div>

      {row.agentMetrics && (
        <AgentRowDetailSection
          metrics={row.agentMetrics}
          taskOutcome={{ passed: row.passed, total: row.total, passRate: row.passRate }}
          locale={locale}
        />
      )}

      {categories.length > 0 && (
        <div className="border-t border-rule pt-rel-cluster">
          <p className="token-label text-ink-3">{t.categoriesHeading}</p>
          <dl className="mt-rel-tight grid grid-cols-2 gap-x-rel-block gap-y-rel-group @min-[36rem]:grid-cols-3 @min-[56rem]:grid-cols-6">
            {categories.map(({ key, label, score }) => (
              <div
                key={key}
                className={
                  incremental
                    ? "min-w-0 border-t border-rule pt-rel-tight"
                    : "min-w-0 bg-surface-subtle px-inset-nested-sm py-inset-row-compact-y"
                }
              >
                <dt className="truncate font-mono text-[11px] leading-4 tracking-[0.04em] text-ink-2">
                  {label}
                </dt>
                <dd className="mt-rel-atomic">
                  <MetricBar
                    rate={score.passRate}
                    passed={score.passed}
                    total={score.total}
                    align="start"
                    size="sm"
                    className="w-full"
                  />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <BenchmarkLaunchBar
        row={row}
        kind={kind}
        locale={locale}
        securityPolicy={securityPolicy}
        showSecurityBanner={!blockedAdvisory}
      />

      <p className="border-t border-rule pt-rel-group text-xs leading-relaxed text-pretty text-ink-3">
        {t.summaryBoundaryNote}
      </p>
    </div>
  );
}
