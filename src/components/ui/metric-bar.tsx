import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type MetricBarTone = "seal" | "ink" | "muted" | "amber" | "red";

const FILL_TONE_CLASS: Record<MetricBarTone, string> = {
  seal: "bg-seal",
  ink: "bg-ink",
  muted: "bg-ink-3",
  amber: "bg-amber",
  red: "bg-red",
};

export interface MetricBarProps {
  /** Ratio in [0, 1] (e.g. 0.875 renders as 87.5%). Ignored when `percent` is provided. */
  rate?: number | null;
  /** Percentage in [0, 100] (e.g. 87.5 renders as 87.5%). Takes precedence over `rate`. */
  percent?: number | null;
  /** Explicit text replacing the formatted `XX.X%` value. */
  label?: ReactNode;
  passed?: number | null;
  total?: number | null;
  /** Explicit secondary text replacing `passed/total`. */
  ratioLabel?: ReactNode;
  align?: "start" | "end";
  size?: "sm" | "md";
  tone?: MetricBarTone;
  emptyLabel?: ReactNode;
  ariaLabel?: string;
  className?: string;
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function MetricBar({
  rate,
  percent,
  label,
  passed,
  total,
  ratioLabel,
  align = "start",
  size = "md",
  tone = "seal",
  emptyLabel = "—",
  ariaLabel,
  className,
}: MetricBarProps) {
  const numericPercent =
    percent != null && Number.isFinite(percent)
      ? clampPercent(percent)
      : rate != null && Number.isFinite(rate)
        ? clampPercent(rate * 100)
        : null;

  if (numericPercent === null && label === undefined) {
    return (
      <span
        className={cn(
          "font-mono text-xs text-ink-3 tabular-nums",
          align === "end" && "block text-end",
          className,
        )}
      >
        {emptyLabel}
      </span>
    );
  }

  const displayValue = label ?? (numericPercent !== null ? `${numericPercent.toFixed(1)}%` : emptyLabel);
  const displayRatio =
    ratioLabel !== undefined
      ? ratioLabel
      : passed != null && total != null
        ? `${passed}/${total}`
        : null;
  const compact = size === "sm";
  const roundedValue = numericPercent !== null ? Math.round(numericPercent * 10) / 10 : undefined;

  return (
    <div
      className={cn(
        compact ? "w-24" : "w-28",
        align === "end" && "ms-auto",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-baseline font-mono tabular-nums",
          compact ? "gap-rel-atomic" : "gap-rel-tight",
          align === "end" && "justify-end",
        )}
      >
        <span className={cn("text-ink", compact ? "text-[13px] leading-5" : "text-sm leading-5")}>
          {displayValue}
        </span>
        {displayRatio !== null && (
          <span className="text-xs leading-4 text-ink-3">{displayRatio}</span>
        )}
      </div>

      {numericPercent !== null && (
        <div
          role={ariaLabel ? "progressbar" : undefined}
          aria-label={ariaLabel}
          aria-valuemin={ariaLabel ? 0 : undefined}
          aria-valuemax={ariaLabel ? 100 : undefined}
          aria-valuenow={ariaLabel ? roundedValue : undefined}
          aria-hidden={ariaLabel ? undefined : true}
          className={cn(
            "h-[2px] w-full bg-rule",
            compact ? "mt-rel-atomic" : "mt-rel-tight",
          )}
        >
          <div
            className={cn("h-full", FILL_TONE_CLASS[tone])}
            style={{ width: `${numericPercent.toFixed(1)}%` }}
          />
        </div>
      )}
    </div>
  );
}
