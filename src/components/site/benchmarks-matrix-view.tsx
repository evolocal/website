"use client";

import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import { modelLabel } from "@/modules/community/benchmark-rows";
import {
  BENCHMARK_TRACK_SPECS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import type { RankedTrackEntry } from "@/modules/community/benchmark-unified";

export function BenchmarksMatrixView({
  track,
  entries,
  onSelectEntry,
  locale = DEFAULT_LOCALE,
}: {
  track: ScoredTrackSlug;
  entries: readonly RankedTrackEntry[];
  onSelectEntry: (entry: RankedTrackEntry) => void;
  locale?: Locale;
}) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.matrix;
  const catLabels = getBenchmarksMessages(locale).rowDetail.categoryLabels;
  const subKeys = BENCHMARK_TRACK_SPECS[track].subScoreKeys;

  const scoredEntries = entries.filter((entry) =>
    subKeys.some((key) => entry.row.categoryScores?.[key] !== undefined),
  );

  if (subKeys.length === 0 || scoredEntries.length === 0) {
    return (
      <div className="border-y border-rule py-8 font-mono text-xs text-ink-3">{t.empty}</div>
    );
  }

  const maxByCol = new Map<string, number>();
  for (const key of subKeys) {
    let best = -1;
    for (const entry of scoredEntries) {
      const rate = entry.row.categoryScores?.[key]?.passRate;
      if (rate !== undefined && rate > best) best = rate;
    }
    if (best >= 0) maxByCol.set(key, best);
  }

  return (
    <section data-subscore-matrix={track} className="space-y-3">
      <div>
        <p className="token-label text-ink-3">{t.kicker}</p>
        <p className="mt-1 text-xs text-ink-2">{t.subtitle}</p>
      </div>

      <ScrollArea axis="x" stickyHorizontal>
        <table className="w-full border-collapse border-y border-ink text-start text-sm">
          <thead>
            <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.06em] text-ink-3">
              <th className="w-10 py-inset-row-y ps-1 pe-2 text-end font-normal">#</th>
              <th className="min-w-[200px] py-inset-row-y pe-4 text-start font-normal">
                {hub.table.model}
              </th>
              <th className="w-24 py-inset-row-y pe-3 text-end font-normal">{t.overallCol}</th>
              {subKeys.map((key) => (
                <th key={key} className="w-24 py-inset-row-y pe-3 text-end font-normal whitespace-nowrap">
                  {catLabels[key] ?? key}
                </th>
              ))}
              <th className="min-w-[160px] py-inset-row-y pe-1 text-start font-normal">
                {hub.table.environment}
              </th>
            </tr>
          </thead>
          <tbody>
            {scoredEntries.map((entry) => {
              const { row, rank } = entry;
              return (
                <tr
                  key={row.key}
                  onClick={() => onSelectEntry(entry)}
                  className="cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover"
                >
                  <td
                    className={cn(
                      "py-3 ps-1 pe-2 text-end align-middle font-mono text-xs tabular-nums",
                      rank <= 3 ? "text-seal" : "text-ink-3",
                    )}
                  >
                    {String(rank).padStart(2, "0")}
                  </td>
                  <td className="py-3 pe-4 align-middle">
                    <div className="truncate text-sm leading-5 text-ink">{modelLabel(row)}</div>
                    <div className="mt-1 font-mono text-[11px] leading-4 text-ink-3">
                      {row.meta?.quantization || row.artifactId}
                    </div>
                  </td>
                  <td className="py-3 pe-3 text-end align-middle font-mono text-sm tabular-nums text-ink">
                    {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                  </td>
                  {subKeys.map((key) => {
                    const score = row.categoryScores?.[key];
                    const best = maxByCol.get(key);
                    const isTop =
                      score !== undefined && best !== undefined && Math.abs(score.passRate - best) < 1e-6;
                    return (
                      <td key={key} className="py-3 pe-3 text-end align-middle font-mono text-xs tabular-nums">
                        {score ? (
                          <span
                            className={cn(
                              "inline-flex h-6 min-w-[60px] items-center justify-center border px-2 py-0 leading-4",
                              isTop
                                ? "border-seal bg-surface-selected text-seal"
                                : "border-transparent text-ink-2",
                            )}
                          >
                            <span className="optical-trim">{(score.passRate * 100).toFixed(1)}%</span>
                          </span>
                        ) : (
                          <span className="text-ink-3">—</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="py-3 pe-1 align-middle font-mono text-xs text-ink-2">
                    {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)} ·{" "}
                    <span className="text-seal">{row.engine}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollArea>
    </section>
  );
}
