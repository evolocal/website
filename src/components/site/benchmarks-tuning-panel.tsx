import {
  TuningGainBadge,
  TuningSummaryChip,
} from "@/components/site/benchmarks-tuning-badge";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import type { BenchmarkRow, BenchmarkTab } from "@/modules/community/benchmark-rows";
import { countTuningChanges } from "@/modules/community/launch-config";

export function BenchmarkTuningPanel({
  row,
  kind,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  locale?: Locale;
}) {
  const tuning = row.launchConfig?.tuning;
  if (!tuning) return null;

  const t = getBenchmarksMessages(locale).tuning;
  const baseTps = tuning.base_tps;
  const targetTps = tuning.tuned_tps ?? row.speed;
  const hasBars =
    baseTps !== undefined &&
    Number.isFinite(baseTps) &&
    baseTps > 0 &&
    targetTps !== null &&
    Number.isFinite(targetTps) &&
    targetTps > 0;
  const maxTps = hasBars ? Math.max(baseTps, targetTps) : 1;
  const basePct = hasBars ? Math.max(1, Math.min(100, Math.round((baseTps / maxTps) * 100))) : 0;
  const tunedPct = hasBars
    ? Math.max(1, Math.min(100, Math.round((targetTps / maxTps) * 100)))
    : 0;
  const changedCount = countTuningChanges(tuning);
  const hasMeta = Boolean(tuning.mode || tuning.answer_class || changedCount > 0);
  const classDesc = tuning.answer_class ? t.tooltipByClass[tuning.answer_class] : t.tooltipGeneric;

  return (
    <div data-tuning-panel="true" className="min-w-0 space-y-rel-group">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-rel-tight">
        <p className="token-label text-ink-3">{t.panelHeading}</p>
        <TuningSummaryChip tuning={tuning} locale={locale} />
      </div>

      <div className="space-y-rel-group border border-rule-strong bg-paper px-inset-nested py-inset-nested-sm">
        {hasBars ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-rel-tight">
              <div className="font-mono tabular-nums">
                <span className="text-sm text-ink-3">{baseTps.toFixed(1)}</span>
                <span aria-hidden="true" className="mx-rel-tight text-ink-3">
                  →
                </span>
                <strong className="text-lg text-ink">{targetTps.toFixed(1)}</strong>
                <span className="ms-1 text-[11px] text-ink-3">tok/s</span>
              </div>
              <TuningGainBadge tuning={tuning} locale={locale} />
            </div>

            <div
              data-tuning-bars="true"
              className="space-y-rel-tight font-mono text-[11px] tabular-nums"
            >
              <div className="grid grid-cols-[56px_minmax(0,1fr)_80px] items-center gap-rel-tight">
                <span className="text-ink-3">{t.baselineLabel}</span>
                <div className="h-2 border border-rule bg-surface-subtle">
                  <div className="h-full bg-ink-3/45" style={{ width: `${basePct}%` }} />
                </div>
                <span className="text-end text-ink-3">{baseTps.toFixed(1)} tok/s</span>
              </div>
              <div className="grid grid-cols-[56px_minmax(0,1fr)_80px] items-center gap-rel-tight">
                <span className="text-ink">{t.tunedLabel}</span>
                <div className="h-2 border border-rule bg-surface-subtle">
                  <div className="h-full bg-seal" style={{ width: `${tunedPct}%` }} />
                </div>
                <span className="text-end text-ink">{targetTps.toFixed(1)} tok/s</span>
              </div>
            </div>
          </>
        ) : (
          <div data-tuning-legacy-summary="true" className="space-y-rel-tight">
            <div className="flex flex-wrap items-center justify-between gap-rel-tight">
              <span className="font-mono text-xs text-ink">
                {t.sourceLabel[tuning.source]}
                {tuning.answer_class ? ` · ${t.classLabel[tuning.answer_class]}` : ""}
              </span>
              <TuningGainBadge tuning={tuning} locale={locale} />
            </div>
            <p className="text-xs leading-relaxed text-ink-2">{classDesc}</p>
          </div>
        )}

        {hasMeta && (
          <div className="flex flex-wrap items-center gap-x-rel-cluster gap-y-rel-atomic border-t border-rule pt-rel-tight font-mono text-[11px] text-ink-2">
            {tuning.mode && (
              <span>
                {t.strategyMetaLabel}
                {t.modeLabel[tuning.mode]}
              </span>
            )}
            {tuning.answer_class && (
              <span>
                {t.consistencyMetaLabel}
                {t.classLabel[tuning.answer_class]}
              </span>
            )}
            {changedCount > 0 && <span>{t.changedCountMeta(changedCount)}</span>}
          </div>
        )}

        {kind === "aggregates" && (
          <p
            data-tuning-aggregate-note="true"
            className="border-t border-rule pt-rel-tight text-[11px] leading-relaxed text-ink-3"
          >
            {t.aggregateComparisonNote}
          </p>
        )}
      </div>
    </div>
  );
}
