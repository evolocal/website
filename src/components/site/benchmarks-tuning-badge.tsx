import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { cn } from "@/lib/utils";
import type {
  LaunchTuningAnswerClass,
  LaunchTuningRecord,
} from "@/modules/community/launch-config";

function tuningToneClass(answerClass?: LaunchTuningAnswerClass): string {
  switch (answerClass) {
    case "placement":
    case "nonrepeatable":
      return "border-amber/40 bg-amber/10 text-amber";
    case "quality":
      return "border-red/40 bg-red-tint text-red";
    case "exact":
    default:
      return "border-seal/35 bg-seal-tint text-seal";
  }
}

function tuningDotClass(answerClass?: LaunchTuningAnswerClass): string {
  switch (answerClass) {
    case "placement":
    case "nonrepeatable":
      return "bg-amber";
    case "quality":
      return "bg-red";
    case "exact":
    default:
      return "bg-seal";
  }
}

export function tuningGainToneClass(answerClass?: LaunchTuningAnswerClass): string {
  switch (answerClass) {
    case "placement":
    case "nonrepeatable":
      return "border-amber/40 bg-amber/10 text-amber";
    case "quality":
      return "border-red/40 bg-red-tint text-red";
    case "exact":
    default:
      return "border-ink bg-ink text-paper";
  }
}

export function formatTuningGainPct(gainPct: number | undefined): string | null {
  if (gainPct === undefined || !Number.isFinite(gainPct)) return null;
  const rounded = Math.round(gainPct * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const text = Number.isInteger(normalized) ? String(normalized) : normalized.toFixed(1);
  return normalized > 0 ? `+${text}%` : `${text}%`;
}

export function buildTuningTooltip(
  tuning: LaunchTuningRecord,
  locale: Locale = DEFAULT_LOCALE,
  includeGain = true,
): string {
  const t = getBenchmarksMessages(locale).tuning;
  const base = tuning.answer_class ? t.tooltipByClass[tuning.answer_class] : t.tooltipGeneric;
  const meta: string[] = [];
  if (tuning.mode) meta.push(t.modeLabel[tuning.mode]);
  if (includeGain) {
    const gain = formatTuningGainPct(tuning.gain_pct);
    if (gain) meta.push(gain);
  }
  if (
    tuning.base_tps !== undefined &&
    Number.isFinite(tuning.base_tps) &&
    tuning.tuned_tps !== undefined &&
    Number.isFinite(tuning.tuned_tps)
  ) {
    meta.push(`${tuning.base_tps.toFixed(1)} → ${tuning.tuned_tps.toFixed(1)} tok/s`);
  }
  return meta.length > 0 ? `${base}${t.formatTooltipMeta(meta)}` : base;
}

export function TuningGainBadge({
  tuning,
  locale = DEFAULT_LOCALE,
  className,
}: {
  tuning: LaunchTuningRecord;
  locale?: Locale;
  className?: string;
}) {
  const gain = formatTuningGainPct(tuning.gain_pct);
  if (!gain) return null;
  const tooltip = buildTuningTooltip(tuning, locale, true);
  return (
    <span
      data-tuning-gain={tuning.answer_class ?? "default"}
      title={tooltip}
      className={cn(
        "inline-flex h-5 min-w-[56px] shrink-0 items-center justify-center border px-inset-micro-tight-x py-0 font-mono text-[11px] leading-4 tabular-nums whitespace-nowrap",
        tuningGainToneClass(tuning.answer_class),
        className,
      )}
    >
      <span className="optical-trim">{gain}</span>
    </span>
  );
}

export function TuningBadge({
  tuning,
  compact = false,
  locale = DEFAULT_LOCALE,
  className,
}: {
  tuning: LaunchTuningRecord;
  compact?: boolean;
  locale?: Locale;
  className?: string;
}) {
  const t = getBenchmarksMessages(locale).tuning;
  const label = tuning.answer_class
    ? compact
      ? t.classLabel[tuning.answer_class]
      : t.badgeByClass[tuning.answer_class]
    : t.badgeGeneric;
  const tooltip = buildTuningTooltip(tuning, locale, true);
  return (
    <span
      data-tuning-class={tuning.answer_class ?? "default"}
      title={tooltip}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-rel-atomic border px-inset-micro-x py-0 font-mono text-[11px] leading-4 whitespace-nowrap",
        tuningToneClass(tuning.answer_class),
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-[7px] w-[7px] shrink-0 rounded-full", tuningDotClass(tuning.answer_class))}
      />
      <span className="optical-trim">{label}</span>
    </span>
  );
}

export function TuningSummaryChip({
  tuning,
  locale = DEFAULT_LOCALE,
  className,
}: {
  tuning: LaunchTuningRecord;
  locale?: Locale;
  className?: string;
}) {
  const t = getBenchmarksMessages(locale).tuning;
  const parts = [t.sourceLabel[tuning.source]];
  if (tuning.answer_class) {
    parts.push(t.classLabel[tuning.answer_class]);
  }
  const gain = formatTuningGainPct(tuning.gain_pct);
  const label = `${parts.join(" · ")}${gain ? ` (${gain})` : ""}`;
  const tooltip = buildTuningTooltip(tuning, locale, false);
  return (
    <span
      data-tuning-source={tuning.source}
      data-tuning-class={tuning.answer_class ?? "default"}
      title={tooltip}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-rel-atomic border px-inset-micro-x py-0 font-mono text-[11px] leading-4 whitespace-nowrap",
        tuningToneClass(tuning.answer_class),
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-[7px] w-[7px] shrink-0 rounded-full", tuningDotClass(tuning.answer_class))}
      />
      <span className="optical-trim">{label}</span>
    </span>
  );
}
