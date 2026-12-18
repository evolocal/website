import { MetricBar } from "@/components/ui/metric-bar";
import { cn } from "@/lib/utils";
import {
  OS_OPS_PLATFORMS,
  hasOsOpsScores,
  normalizeCategoryScoresDisplay,
  type CategoryScoreDisplay,
  type CategoryScoresDisplayMap,
  type CategoryScoresRecord,
} from "@/modules/community/os-ops";

type CategoryScoresInput = CategoryScoresDisplayMap | CategoryScoresRecord | null | undefined;

function clampPercent(rate: number): number {
  return Math.min(100, Math.max(0, rate * 100));
}

function formatCompactPercent(rate: number): string {
  const pct = clampPercent(rate);
  const roundedTenths = Math.round(pct * 10) / 10;
  return Number.isInteger(roundedTenths) ? `${roundedTenths}%` : `${roundedTenths.toFixed(1)}%`;
}

export function OsScoreCell({
  score,
  align = "start",
}: {
  score: CategoryScoreDisplay | null | undefined;
  align?: "start" | "end";
}) {
  return (
    <MetricBar
      rate={score?.passRate ?? null}
      passed={score?.passed ?? null}
      total={score?.total ?? null}
      align={align}
      size="sm"
    />
  );
}

export function OsInlineBreakdown({
  scores,
  layout = "inline",
  showEmpty = false,
  className,
}: {
  scores: CategoryScoresInput;
  layout?: "inline" | "stacked";
  showEmpty?: boolean;
  className?: string;
}) {
  const normalized = normalizeCategoryScoresDisplay(scores);
  if (!showEmpty && (!normalized || !hasOsOpsScores(normalized))) return null;
  if (layout === "stacked") {
    return (
      <dl
        className={cn(
          "flex w-28 flex-col gap-rel-atomic font-mono text-[11px] leading-tight tabular-nums",
          className,
        )}
      >
        {OS_OPS_PLATFORMS.map((platform) => {
          const entry = normalized?.[platform.key];
          const value = entry
            ? entry.passed !== null && entry.total !== null
              ? `${entry.passed}/${entry.total}`
              : formatCompactPercent(entry.passRate)
            : "—";
          return (
            <div key={platform.key} className="flex items-baseline justify-between gap-rel-tight">
              <dt className="text-ink-3">{platform.label}</dt>
              <dd className={entry ? "text-ink-2" : "text-ink-3"}>{value}</dd>
            </div>
          );
        })}
      </dl>
    );
  }
  return (
    <div
      className={cn(
        "flex flex-wrap items-baseline gap-x-rel-group gap-y-rel-atomic font-mono text-[11px] tabular-nums text-ink-3",
        className,
      )}
    >
      {OS_OPS_PLATFORMS.map((platform) => {
        const entry = normalized?.[platform.key];
        const value = entry
          ? entry.passed !== null && entry.total !== null
            ? `${entry.passed}/${entry.total}`
            : formatCompactPercent(entry.passRate)
          : "—";
        return (
          <span
            key={platform.key}
            className="inline-flex items-baseline gap-rel-atomic whitespace-nowrap"
          >
            <span>{platform.shortLabel}</span>
            <span className={entry ? "text-ink-2" : "text-ink-3"}>{value}</span>
          </span>
        );
      })}
    </div>
  );
}

export function OsMobileGrid({
  scores,
  showEmpty = false,
  className,
}: {
  scores: CategoryScoresInput;
  showEmpty?: boolean;
  className?: string;
}) {
  const normalized = normalizeCategoryScoresDisplay(scores);
  if (!showEmpty && (!normalized || !hasOsOpsScores(normalized))) return null;
  return (
    <dl
      className={cn(
        "mt-rel-group grid grid-cols-3 gap-rel-group border-t border-rule pt-rel-group font-mono tabular-nums",
        className,
      )}
    >
      {OS_OPS_PLATFORMS.map((platform) => {
        const entry = normalized?.[platform.key];
        return (
          <div key={platform.key} className="min-w-0">
            <dt className="text-[11px] tracking-[0.08em] text-ink-3">{platform.label}</dt>
            <dd className="mt-rel-atomic">
              <MetricBar
                rate={entry?.passRate ?? null}
                passed={entry?.passed ?? null}
                total={entry?.total ?? null}
                align="start"
                size="sm"
                className="w-full"
              />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
