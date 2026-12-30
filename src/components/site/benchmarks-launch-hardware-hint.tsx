import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { cn } from "@/lib/utils";
import {
  computeLaunchHardwareHint,
  type LaunchHardwareHintData,
  type LaunchMemoryHintInput,
} from "@/modules/community/benchmark-memory-hint";
import type { BenchmarkRow, BenchmarkTab } from "@/modules/community/benchmark-rows";
import { formatBytes } from "@/modules/community/metric-format";

export {
  COMMON_MEMORY_TIERS_GB,
  computeLaunchHardwareHint,
  recommendMemoryTierGb,
  type LaunchHardwareHintData,
  type LaunchMemoryHintInput,
  type LaunchMemoryKind,
} from "@/modules/community/benchmark-memory-hint";

function formatMeasuredSummary(
  hint: LaunchHardwareHintData,
  kind: BenchmarkTab,
  locale: Locale,
): string | null {
  if (hint.peakBytes === null || hint.recommendedGb === null) return null;
  const t = getBenchmarksMessages(locale).launchHint;
  const prefix = kind === "aggregates" ? t.medianPeakLabel : t.peakLabel;
  const peakText = formatBytes(hint.peakBytes);
  const recText = t.recommended(hint.recommendedGb, t.units[hint.memoryKind]);
  return `${prefix} ${peakText} · ${recText}`;
}

export function formatLaunchMemorySummary(
  row: LaunchMemoryHintInput,
  kind: BenchmarkTab = "submissions",
  locale: Locale = DEFAULT_LOCALE,
): string | null {
  return formatMeasuredSummary(computeLaunchHardwareHint(row), kind, locale);
}

export function buildQuickLaunchTitle(
  row: LaunchMemoryHintInput,
  locale: Locale = DEFAULT_LOCALE,
  baseLabel?: string,
  kind: BenchmarkTab = "submissions",
): string {
  const messages = getBenchmarksMessages(locale);
  const base = baseLabel ?? messages.rowDetail.launchInInferYard;
  const summary = formatLaunchMemorySummary(row, kind, locale);
  const parts: string[] = [];
  if (summary) parts.push(summary);
  if (row.launchConfig?.memory_override === true) {
    parts.push(messages.memoryOverride.badge);
  }
  if (parts.length === 0) return base;
  const joined = parts.join(" · ");
  return locale === "zh" ? `${base}（${joined}）` : `${base} (${joined})`;
}

export function BenchmarksLaunchHardwareHint({
  row,
  kind,
  locale = DEFAULT_LOCALE,
  showMemoryOverride = true,
  className,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  locale?: Locale;
  showMemoryOverride?: boolean;
  className?: string;
}) {
  const hint = computeLaunchHardwareHint(row);
  const measuredText = formatMeasuredSummary(hint, kind, locale);
  const hardwareFallback =
    measuredText === null && !hint.unknownHardware && hint.hardwareLabel
      ? getBenchmarksMessages(locale).launchHint.refHardware(hint.hardwareLabel)
      : null;
  const showOverride = showMemoryOverride && hint.memoryOverride;

  if (!measuredText && !hardwareFallback && !showOverride) return null;

  return (
    <div
      data-launch-hardware-hint-bar="true"
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      {measuredText && hint.recommendedGb !== null && (
        <span
          data-launch-hardware-hint="measured"
          data-memory-kind={hint.memoryKind}
          data-recommended-gb={String(hint.recommendedGb)}
          title={hint.hardwareLabel ?? undefined}
          className="inline-flex h-6 items-center border border-rule bg-surface-subtle px-2 py-0 font-mono text-[11px] leading-4 tabular-nums text-ink-2"
        >
          <span className="optical-trim">{measuredText}</span>
        </span>
      )}
      {hardwareFallback && (
        <span
          data-launch-hardware-hint="hardware-only"
          className="inline-flex h-6 items-center border border-rule bg-surface-subtle px-2 py-0 font-mono text-[11px] leading-4 text-ink-3"
        >
          <span className="optical-trim">{hardwareFallback}</span>
        </span>
      )}
      {showOverride && <MemoryOverrideBadge launchConfig={row.launchConfig} locale={locale} />}
    </div>
  );
}
