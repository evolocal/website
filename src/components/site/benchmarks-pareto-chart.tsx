"use client";

import { useMemo, useState } from "react";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import {
  BaseModelOriginInline,
  ModelOrgLogo,
} from "@/components/site/benchmarks-model-cells";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import { computeParetoFrontier } from "@/modules/community/benchmark-pareto";
import { MIN_FRONTIER_PASS_RATE } from "@/modules/community/benchmark-quality-floor";
import { memoryFootprint, modelLabel } from "@/modules/community/benchmark-rows";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import type {
  RankedTrackEntry,
  UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";

const SVG_W = 920;
const SVG_H = 380;
const PAD_L = 56;
const PAD_R = 40;
const PAD_T = 36;
const PAD_B = 48;

export function BenchmarksParetoChart({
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
  const t = getBenchmarksHubMessages(locale).pareto;
  const isAgent = track === "agent";
  const [agentAxis, setAgentAxis] = useState<"decode" | "warm_ttft">("decode");
  const [qualityFloorOnly, setQualityFloorOnly] = useState(true);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const useWarmAxis = isAgent && agentAxis === "warm_ttft";

  const { pareto, hasLowScoreRows } = useMemo(() => {
    const hasLow = entries.some(
      (e) => e.row.passRate !== null && e.row.passRate < MIN_FRONTIER_PASS_RATE,
    );
    const activeEntries = qualityFloorOnly
      ? entries.filter(
          (e) =>
            e.row.passRate !== null &&
            Number.isFinite(e.row.passRate) &&
            e.row.passRate >= MIN_FRONTIER_PASS_RATE,
        )
      : entries;

    const inputs = activeEntries
      .map((entry) => {
        const row: UnifiedBenchmarkRow = entry.row;
        const y = row.passRate !== null ? row.passRate * 100 : null;
        const x = useWarmAxis
          ? (row.agentMetrics?.warm_ttft_p50_ms ?? null)
          : isAgent
            ? (row.agentMetrics?.decode_tps_median ?? row.decodeTps ?? row.speed)
            : row.speed;
        if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
          return null;
        }
        return {
          id: row.key,
          label: modelLabel(row),
          x,
          y,
          weight: memoryFootprint(row),
          payload: entry,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      pareto: computeParetoFrontier(inputs, {
        xDirection: useWarmAxis ? "lower" : "higher",
        yDirection: "higher",
      }),
      hasLowScoreRows: hasLow,
    };
  }, [entries, isAgent, useWarmAxis, qualityFloorOnly]);

  const minX = Math.max(0, pareto.minX * 0.9);
  const maxX = pareto.maxX === minX ? minX + 10 : pareto.maxX * 1.1;
  const minY = pareto.minY <= 15 ? 0 : Math.max(0, Math.floor((pareto.minY - 6) / 10) * 10);
  const maxY = 100;

  const scaleX = (x: number) =>
    PAD_L + ((x - minX) / Math.max(1e-6, maxX - minX)) * (SVG_W - PAD_L - PAD_R);
  const scaleY = (y: number) =>
    SVG_H - PAD_B - ((y - minY) / Math.max(1e-6, maxY - minY)) * (SVG_H - PAD_T - PAD_B);

  const midY = Math.round((minY + maxY) / 10) * 5;
  const yTicks = [minY, midY, maxY];
  const xTicks = [minX, (minX + maxX) / 2, maxX];
  const polyPoints = pareto.frontier
    .map((pt) => `${scaleX(pt.x).toFixed(1)},${scaleY(pt.y).toFixed(1)}`)
    .join(" ");

  const frontierIndexById = new Map(pareto.frontier.map((pt, idx) => [pt.id, idx]));

  const hovered = pareto.points.find((pt) => pt.id === hoveredKey) ?? null;

  return (
    <section
      data-pareto-chart={track}
      className="border border-rule-strong bg-paper px-inset-nested py-inset-nested"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="token-label text-ink-3">{t.kicker}</p>
          <p className="mt-1 text-xs text-ink-2">{t.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          {hasLowScoreRows && (
            <div className="inline-flex min-h-7 max-sm:min-h-11 items-stretch border border-rule-strong">
              <button
                type="button"
                aria-pressed={qualityFloorOnly}
                onClick={() => setQualityFloorOnly(true)}
                className={cn(
                  "inline-flex max-sm:min-h-11 cursor-pointer items-center justify-center border-e border-rule px-2 py-0 text-xs leading-4",
                  qualityFloorOnly ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">{t.qualityFloorOnly}</span>
              </button>
              <button
                type="button"
                aria-pressed={!qualityFloorOnly}
                onClick={() => setQualityFloorOnly(false)}
                className={cn(
                  "inline-flex max-sm:min-h-11 cursor-pointer items-center justify-center px-2 py-0 text-xs leading-4",
                  !qualityFloorOnly ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">{t.showAllPoints}</span>
              </button>
            </div>
          )}
          {isAgent && (
            <div className="inline-flex min-h-7 max-sm:min-h-11 items-stretch border border-rule-strong">
              <button
                type="button"
                aria-pressed={agentAxis === "decode"}
                onClick={() => setAgentAxis("decode")}
                className={cn(
                  "inline-flex max-sm:min-h-11 cursor-pointer items-center justify-center border-e border-rule px-2 py-0 text-xs leading-4",
                  agentAxis === "decode" ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">{t.axisToggleDecode}</span>
              </button>
              <button
                type="button"
                aria-pressed={agentAxis === "warm_ttft"}
                onClick={() => setAgentAxis("warm_ttft")}
                className={cn(
                  "inline-flex max-sm:min-h-11 cursor-pointer items-center justify-center px-2 py-0 text-xs leading-4",
                  agentAxis === "warm_ttft" ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">{t.axisToggleWarm}</span>
              </button>
            </div>
          )}
          <span className="inline-flex items-center gap-1 text-[11px] leading-4 text-seal">
            <svg width="8" height="8" aria-hidden="true" className="shrink-0">
              <circle cx="4" cy="4" r="3" fill="currentColor" />
            </svg>
            <span className="optical-trim">{t.legendFrontier}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] leading-4 text-ink-3">
            <svg width="8" height="8" aria-hidden="true" className="shrink-0">
              <circle cx="4" cy="4" r="3" fill="var(--paper)" stroke="currentColor" strokeWidth="1.25" />
            </svg>
            <span className="optical-trim">{t.legendOther}</span>
          </span>
        </div>
      </div>

      {pareto.points.length === 0 ? (
        <div className="mt-3 border-t border-rule py-8 font-mono text-xs text-ink-3">{t.empty}</div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-label={t.kicker}
            className="h-[320px] w-full min-w-[640px]"
          >
            {yTicks.map((tick) => {
              const cy = scaleY(tick);
              return (
                <g key={`y-${tick}`}>
                  <line
                    x1={PAD_L}
                    y1={cy}
                    x2={SVG_W - PAD_R}
                    y2={cy}
                    stroke="var(--rule)"
                    strokeDasharray="3,3"
                  />
                  <text
                    x={PAD_L - 8}
                    y={cy}
                    dominantBaseline="central"
                    textAnchor="end"
                    fill="var(--ink-3)"
                    fontSize="11"
                    className="font-mono"
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {xTicks.map((tick, idx) => {
              const cx = scaleX(tick);
              return (
                <text
                  key={`x-${idx}`}
                  x={cx}
                  y={SVG_H - PAD_B + 18}
                  textAnchor={idx === 0 ? "start" : idx === xTicks.length - 1 ? "end" : "middle"}
                  fill="var(--ink-3)"
                  fontSize="11"
                  className="font-mono"
                >
                  {useWarmAxis ? `${Math.round(tick)}ms` : `${tick.toFixed(0)}`}
                </text>
              );
            })}

            <line
              x1={PAD_L}
              y1={SVG_H - PAD_B}
              x2={SVG_W - PAD_R}
              y2={SVG_H - PAD_B}
              stroke="var(--ink)"
            />
            <line
              x1={PAD_L}
              y1={PAD_T}
              x2={PAD_L}
              y2={SVG_H - PAD_B}
              stroke="var(--ink)"
            />
            <text
              x={SVG_W - PAD_R}
              y={SVG_H - 8}
              textAnchor="end"
              fill="var(--ink-3)"
              fontSize="11"
              className="font-mono"
            >
              {useWarmAxis ? t.xAxisWarmTtft : isAgent ? t.xAxisAgentDecode : t.xAxisSpeed}
            </text>

            {pareto.frontier.length >= 2 && (
              <polyline
                points={polyPoints}
                fill="none"
                stroke="var(--seal)"
                strokeWidth="1.5"
              />
            )}

            {pareto.points.map((pt) => {
              const cx = scaleX(pt.x);
              const cy = scaleY(pt.y);
              const isHovered = hoveredKey === pt.id;
              const showLabel = pt.isFrontier || isHovered;
              const fIdx = frontierIndexById.get(pt.id) ?? 0;
              const flipLeft = cx > SVG_W - PAD_R - 180;
              const nearTop = cy < PAD_T + 26;
              const labelDy = nearTop ? (fIdx % 2 === 0 ? -12 : 18) : -12;
              const labelX = flipLeft ? cx - 10 : cx + 10;
              const labelY = cy + labelDy;
              const approxW = Math.min(200, pt.label.length * 6.8 + 10);
              const rectX = flipLeft ? labelX - approxW + 4 : labelX - 4;
              const metricText = useWarmAxis
                ? `${Math.round(pt.x)} ms`
                : `${pt.x.toFixed(1)} tok/s`;
              const ariaLabel = `${pt.label} · ${pt.payload.row.engine} · ${pt.y.toFixed(1)}% · ${metricText}`;
              return (
                <g
                  key={pt.id}
                  tabIndex={0}
                  role="button"
                  aria-label={ariaLabel}
                  onMouseEnter={() => setHoveredKey(pt.id)}
                  onMouseLeave={() => setHoveredKey((cur) => (cur === pt.id ? null : cur))}
                  onFocus={() => setHoveredKey(pt.id)}
                  onBlur={() => setHoveredKey((cur) => (cur === pt.id ? null : cur))}
                  onClick={() => onSelectEntry(pt.payload)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelectEntry(pt.payload);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  {isHovered && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={12}
                      fill="none"
                      stroke="var(--ink)"
                      strokeWidth="1.5"
                      strokeDasharray="2,2"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 8 : pt.isFrontier ? 6 : 4.5}
                    fill={pt.isFrontier ? "var(--seal)" : "var(--paper)"}
                    stroke={pt.isFrontier || isHovered ? "var(--seal)" : "var(--ink)"}
                    strokeWidth={isHovered ? 2 : 1.5}
                  />
                  {showLabel && (
                    <g className="pointer-events-none">
                      <rect
                        x={rectX}
                        y={labelY - 8}
                        width={approxW}
                        height={16}
                        fill="var(--paper)"
                        fillOpacity="0.92"
                      />
                      <text
                        x={labelX}
                        y={labelY}
                        dominantBaseline="central"
                        textAnchor={flipLeft ? "end" : "start"}
                        fill={isHovered ? "var(--seal)" : "var(--ink)"}
                        fontSize="11"
                        className="font-mono"
                      >
                        {pt.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {hovered && (() => {
        const identity = resolveModelPublishingIdentity({
          title: hovered.label,
          modelPublisher: hovered.payload.row.meta?.model_publisher,
          artifactPublisher: hovered.payload.row.meta?.artifact_publisher,
          baseModel: hovered.payload.row.meta?.base_model,
          sources: hovered.payload.row.meta?.sources ?? [],
        });
        return (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-2 font-mono text-xs text-ink">
            <span className="flex flex-wrap items-center gap-2">
              <ModelOrgLogo org={identity.org} size="xs" />
              <span>{hovered.label}</span>
              {identity.derived && (
                <BaseModelOriginInline origin={identity.derived} locale={locale} compact />
              )}
              <span className="inline-flex flex-wrap items-center gap-1">
                <span aria-hidden="true" className="text-ink-3">·</span>
                <span className="text-ink-3">{hovered.payload.row.hardwareLabel}</span>
                <span aria-hidden="true" className="text-ink-3">·</span>
                <EngineInline engine={hovered.payload.row.engine} />
              </span>
              <MemoryOverrideBadge
                launchConfig={hovered.payload.row.launchConfig}
                compact
                locale={locale}
              />
            </span>
            <span className="tabular-nums">
              {hovered.y.toFixed(1)}% ·{" "}
              {useWarmAxis ? `${Math.round(hovered.x)} ms` : `${hovered.x.toFixed(1)} tok/s`}
            </span>
          </div>
        );
      })()}
    </section>
  );
}
