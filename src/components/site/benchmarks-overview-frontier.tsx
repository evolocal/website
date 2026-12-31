"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import {
  DualLogoNodePin,
  FrontierCrosshair,
  FrontierDotPin,
  FrontierInspectorBar,
  resolveNodeBrand,
  selectFrontierNodes,
} from "@/components/site/benchmarks-frontier-nodes";
import { formatTuningGainPct } from "@/components/site/benchmarks-tuning-badge";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { computeParetoFrontier } from "@/modules/community/benchmark-pareto";
import { memoryFootprint, modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

const PLOT_W = 1000;
const PLOT_H = 500;
const TOP_HEADROOM_PCT = 14;
const BOTTOM_PAD_PCT = 6;
const LEFT_PAD_PCT = 4;
const RIGHT_PAD_PCT = 6;

function scaleLeftPct(x: number, maxX: number): number {
  return LEFT_PAD_PCT + (x / Math.max(1e-6, maxX)) * (100 - LEFT_PAD_PCT - RIGHT_PAD_PCT);
}

function scaleTopPct(y: number, minY: number, maxY: number): number {
  return (
    TOP_HEADROOM_PCT +
    ((maxY - y) / Math.max(1e-6, maxY - minY)) * (100 - TOP_HEADROOM_PCT - BOTTOM_PAD_PCT)
  );
}

export interface HeroStatsSummary {
  bestPass: UnifiedBenchmarkRow | null;
  bestSpeed: UnifiedBenchmarkRow | null;
  bestTuning: UnifiedBenchmarkRow | null;
  modelCount: number;
}

interface BenchmarksOverviewFrontierProps {
  activeLensLabel: string;
  filteredPool: readonly UnifiedBenchmarkRow[];
  hiddenLowCount: number;
  stats: HeroStatsSummary;
  hoveredId?: string | null;
  onHoverChange?: (id: string | null) => void;
  locale?: Locale;
}

export function BenchmarksOverviewFrontier({
  activeLensLabel,
  filteredPool,
  hiddenLowCount,
  stats,
  hoveredId: controlledHoveredId,
  onHoverChange,
  locale = DEFAULT_LOCALE,
}: BenchmarksOverviewFrontierProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.overview;
  const [localHoveredId, setLocalHoveredId] = useState<string | null>(null);
  const hoveredId = controlledHoveredId !== undefined ? controlledHoveredId : localHoveredId;
  const activate = (id: string) => {
    if (onHoverChange) onHoverChange(id);
    else setLocalHoveredId(id);
  };
  const deactivate = (id: string) => {
    if (onHoverChange) {
      if (hoveredId === id) onHoverChange(null);
    } else {
      setLocalHoveredId((cur) => (cur === id ? null : cur));
    }
  };

  const pareto = useMemo(() => {
    const inputs = filteredPool
      .map((row) => {
        if (row.passRate === null || row.speed === null) return null;
        return {
          id: row.key,
          label: modelLabel(row),
          x: row.speed,
          y: row.passRate * 100,
          weight: memoryFootprint(row),
          payload: row,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    return computeParetoFrontier(inputs, { xDirection: "higher", yDirection: "higher" });
  }, [filteredPool]);

  const maxX = Math.max(40, Math.ceil((pareto.maxX * 1.1) / 20) * 20);
  const rawMinY = Math.floor((pareto.minY - 3) / 10) * 10;
  const minY = pareto.points.length === 0 ? 70 : Math.max(0, Math.min(80, rawMinY));
  const maxY = 100;

  const toLeftPct = (x: number) => scaleLeftPct(x, maxX);
  const toTopPct = (y: number) => scaleTopPct(y, minY, maxY);

  const yStep = maxY - minY <= 30 ? 10 : 20;
  const yTicks: number[] = [];
  for (let tick = minY; tick <= maxY; tick += yStep) yTicks.push(tick);
  if (yTicks[yTicks.length - 1] !== maxY) yTicks.push(maxY);

  const xStep = maxX <= 80 ? 20 : maxX <= 160 ? 40 : 60;
  const xTicks: number[] = [];
  for (let tick = 0; tick <= maxX; tick += xStep) xTicks.push(tick);

  const polySvg = pareto.frontier.map((pt) => ({
    x: (toLeftPct(pt.x) / 100) * PLOT_W,
    y: (toTopPct(pt.y) / 100) * PLOT_H,
  }));
  const polyPoints = polySvg.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const baselineY = ((100 - BOTTOM_PAD_PCT) / 100) * PLOT_H;
  const areaPoints =
    polySvg.length >= 2
      ? `${polySvg[0]?.x.toFixed(1)},${baselineY.toFixed(1)} ${polyPoints} ${polySvg[polySvg.length - 1]?.x.toFixed(1)},${baselineY.toFixed(1)}`
      : "";

  const { featured: featuredMarkers, dots: nonFeaturedDots } = useMemo(
    () =>
      selectFrontierNodes(
        pareto.points,
        pareto.frontier,
        (x) => scaleLeftPct(x, maxX),
        (y) => scaleTopPct(y, minY, maxY),
      ),
    [pareto.points, pareto.frontier, maxX, minY, maxY],
  );

  const hoveredPoint = pareto.points.find((pt) => pt.id === hoveredId) ?? null;
  const activePoint = hoveredPoint ?? pareto.frontier[0] ?? pareto.points[0] ?? null;
  const activeBrand = activePoint ? resolveNodeBrand(activePoint.payload) : null;

  const sweetLeftPct = toLeftPct(Math.min(maxX * 0.45, 100));
  const sweetTopPct = toTopPct(100);
  const sweetBottomPct = toTopPct(Math.max(minY, 95));
  const showSweetSpot = maxY - minY >= 15 && maxX >= 100 && pareto.points.length >= 5;
  const isSweetLabelBoxClear = (leftStartPct: number, rightEndPct: number): boolean => {
    const yMin = sweetBottomPct - 2;
    const yMax = sweetBottomPct + 14;
    for (const dot of nonFeaturedDots) {
      if (
        dot.leftPct >= leftStartPct - 4 &&
        dot.leftPct <= rightEndPct + 4 &&
        dot.topPct >= yMin &&
        dot.topPct <= yMax
      ) {
        return false;
      }
    }
    for (const item of featuredMarkers) {
      const belowCallout = item.isCallout && item.calloutPlacement === "below";
      const boxTop = belowCallout ? item.topPct : item.topPct - 6;
      const boxBottom = belowCallout ? item.topPct + 26 : item.topPct + 6;
      const boxLeft = item.isCallout ? item.leftPct - 24 : item.leftPct - 5;
      const boxRight = item.leftPct + 5;
      if (boxRight >= leftStartPct && boxLeft <= rightEndPct && boxBottom >= yMin && boxTop <= yMax) {
        return false;
      }
    }
    return true;
  };
  const sweetLabelAlign: "right" | "left" | "hidden" = !showSweetSpot
    ? "hidden"
    : isSweetLabelBoxClear(100 - RIGHT_PAD_PCT - 20, 100 - RIGHT_PAD_PCT)
      ? "right"
      : isSweetLabelBoxClear(sweetLeftPct, sweetLeftPct + 20)
        ? "left"
        : "hidden";

  return (
    <div className="flex flex-col justify-between bg-paper p-6 text-ink lg:col-span-7">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-[11px] leading-4 tracking-[0.1em] text-ink-3 uppercase">
                {t.frontierKicker}
              </p>
              <span className="inline-flex h-5 items-center border border-rule-strong bg-surface-subtle px-2 py-0 font-mono text-[10px] leading-4 text-ink-2">
                <span className="optical-trim">{t.qualityFloorBadge(hiddenLowCount)}</span>
              </span>
            </div>
            <h2 className="mt-1 flex flex-wrap items-baseline gap-x-3 text-xl font-normal tracking-[-0.02em] text-ink sm:text-2xl">
              <span>{activeLensLabel}</span>
              <span className="font-mono text-xs text-seal">
                {t.runsCount(filteredPool.length)} · {t.modelsCount(stats.modelCount)}
              </span>
            </h2>
          </div>
          <Link
            href={asRoute(`${localizePath("/benchmarks/core", locale)}?view=pareto`)}
            className="shrink-0 font-mono text-xs text-seal no-underline hover:underline"
          >
            {t.openPareto}
          </Link>
        </div>

        {pareto.points.length > 0 ? (
          <div className="mt-4">
            <div className="relative ps-10 pb-6">
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-0 bottom-6 w-9">
                {yTicks.map((tick) => (
                  <span
                    key={`yl-${tick}`}
                    style={{ top: `${toTopPct(tick)}%` }}
                    className="absolute end-1 -translate-y-1/2 font-mono text-[10px] tabular-nums text-ink-3"
                  >
                    {tick}%
                  </span>
                ))}
              </div>

              <div className="relative h-[248px] w-full border border-rule-strong border-s-ink border-b-ink bg-canvas dark:bg-surface-subtle">
                <svg
                  viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={t.frontierKicker}
                  className="h-full w-full"
                >
                  <defs>
                    <linearGradient id="overviewFrontierFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--seal)" stopOpacity="0.16" />
                      <stop offset="100%" stopColor="var(--seal)" stopOpacity="0" />
                    </linearGradient>
                  </defs>

                  {showSweetSpot && (
                    <rect
                      x={(sweetLeftPct / 100) * PLOT_W}
                      y={(sweetTopPct / 100) * PLOT_H}
                      width={((100 - RIGHT_PAD_PCT - sweetLeftPct) / 100) * PLOT_W}
                      height={Math.max(0, ((sweetBottomPct - sweetTopPct) / 100) * PLOT_H)}
                      fill="var(--seal)"
                      fillOpacity="0.09"
                      className="frontier-area-fade"
                    />
                  )}

                  {yTicks.map((tick) => {
                    const cy = (toTopPct(tick) / 100) * PLOT_H;
                    return (
                      <line
                        key={`gy-${tick}`}
                        x1={0}
                        y1={cy}
                        x2={PLOT_W}
                        y2={cy}
                        stroke="currentColor"
                        strokeDasharray="4,6"
                        vectorEffect="non-scaling-stroke"
                        className="text-rule"
                      />
                    );
                  })}

                  {xTicks.map((tick) => {
                    const cx = (toLeftPct(tick) / 100) * PLOT_W;
                    return (
                      <line
                        key={`gx-${tick}`}
                        x1={cx}
                        y1={0}
                        x2={cx}
                        y2={PLOT_H}
                        stroke="currentColor"
                        strokeDasharray="4,8"
                        vectorEffect="non-scaling-stroke"
                        className="text-rule"
                      />
                    );
                  })}

                  {areaPoints && (
                    <polygon
                      key={`area-${activeLensLabel}`}
                      points={areaPoints}
                      fill="url(#overviewFrontierFill)"
                      className="frontier-area-fade"
                    />
                  )}

                  {pareto.frontier.length >= 2 && (
                    <polyline
                      key={`line-${activeLensLabel}`}
                      points={polyPoints}
                      pathLength={100}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                      className="frontier-line-draw text-seal"
                    />
                  )}
                </svg>

                {hoveredPoint && (
                  <FrontierCrosshair
                    leftPct={toLeftPct(hoveredPoint.x)}
                    topPct={toTopPct(hoveredPoint.y)}
                    passPct={hoveredPoint.y}
                    speedTps={hoveredPoint.x}
                  />
                )}

                {sweetLabelAlign !== "hidden" && (
                  <span
                    style={
                      sweetLabelAlign === "left"
                        ? { top: `${sweetBottomPct}%`, left: `${sweetLeftPct}%` }
                        : { top: `${sweetBottomPct}%`, right: `${RIGHT_PAD_PCT}%` }
                    }
                    className={
                      hoveredId !== null
                        ? "pointer-events-none absolute pt-1 font-mono text-[10px] text-seal opacity-25 transition-opacity"
                        : "pointer-events-none absolute pt-1 font-mono text-[10px] text-seal transition-opacity"
                    }
                  >
                    ↑ {t.sweetSpotLabel}
                  </span>
                )}

                <div key={`pins-${activeLensLabel}`} className="pointer-events-none absolute inset-0">
                  {nonFeaturedDots.map((item, idx) => (
                    <FrontierDotPin
                      key={item.id}
                      item={item}
                      isHovered={hoveredId === item.id}
                      dimmed={hoveredId !== null && hoveredId !== item.id}
                      staggerIndex={idx}
                      locale={locale}
                      onActivate={activate}
                      onDeactivate={deactivate}
                    />
                  ))}
                  {featuredMarkers.map((item, idx) => (
                    <DualLogoNodePin
                      key={item.id}
                      item={item}
                      isHovered={hoveredId === item.id}
                      dimCallout={hoveredId !== null && hoveredId !== item.id}
                      staggerIndex={idx}
                      locale={locale}
                      onActivate={activate}
                      onDeactivate={deactivate}
                    />
                  ))}
                </div>
              </div>

              <div aria-hidden="true" className="pointer-events-none relative mt-1 h-4">
                {xTicks.map((tick, idx) => {
                  const isLast = idx === xTicks.length - 1;
                  const isPenultimate = xTicks.length >= 4 && idx === xTicks.length - 2;
                  return (
                    <span
                      key={`xl-${tick}`}
                      style={isLast ? undefined : { left: `${toLeftPct(tick)}%` }}
                      className={
                        isLast
                          ? "absolute end-0 font-mono text-[10px] tabular-nums text-ink-3"
                          : isPenultimate
                            ? "absolute hidden -translate-x-1/2 font-mono text-[10px] tabular-nums text-ink-3 sm:inline"
                            : "absolute -translate-x-1/2 font-mono text-[10px] tabular-nums text-ink-3"
                      }
                    >
                      {isLast ? `${tick} tok/s →` : tick}
                    </span>
                  );
                })}
              </div>
            </div>

            {activePoint && activeBrand && (
              <FrontierInspectorBar
                row={activePoint.payload}
                brand={activeBrand}
                passPct={activePoint.y}
                speedTps={activePoint.x}
                locale={locale}
              />
            )}
            <p className="mt-2 font-mono text-[10px] text-ink-3">{t.dualLogoLegend}</p>
          </div>
        ) : (
          <div className="my-8 border border-rule-strong p-4 font-mono text-xs text-ink-3">
            {t.picksEmpty}
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-rule-strong pt-4 sm:gap-4">
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-ink-3">{t.topPassLabel}</p>
          <p className="mt-1 font-mono text-xl leading-none tabular-nums text-seal sm:text-3xl">
            {stats.bestPass?.passRate !== null && stats.bestPass?.passRate !== undefined
              ? `${(stats.bestPass.passRate * 100).toFixed(1)}%`
              : "—"}
          </p>
          <p className="mt-1 truncate font-mono text-[11px] text-ink-2">
            {stats.bestPass ? modelLabel(stats.bestPass) : "—"}
          </p>
        </div>
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-ink-3">{t.topSpeedLabel}</p>
          <p className="mt-1 font-mono text-xl leading-none tabular-nums text-ink sm:text-3xl">
            {stats.bestSpeed?.speed !== null && stats.bestSpeed?.speed !== undefined
              ? stats.bestSpeed.speed.toFixed(1)
              : "—"}
            <span className="ms-1 text-[10px] text-ink-3 sm:text-xs">tok/s</span>
          </p>
          <div className="mt-1 flex min-w-0 flex-col items-start gap-1 font-mono text-[11px] text-ink-2 sm:flex-row sm:items-center">
            {stats.bestSpeed ? (
              <>
                <span className="max-w-full truncate">{modelLabel(stats.bestSpeed)}</span>
                <span aria-hidden="true" className="hidden shrink-0 sm:inline">
                  ·
                </span>
                <EngineInline
                  engine={stats.bestSpeed.engine}
                  tone="ink-2"
                  className="max-w-full shrink-0"
                  truncate
                />
              </>
            ) : (
              <span>—</span>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <p className="font-mono text-[11px] text-ink-3">{t.topTuningLabel}</p>
          <p className="mt-1 font-mono text-xl leading-none tabular-nums text-seal sm:text-3xl">
            {formatTuningGainPct(stats.bestTuning?.launchConfig?.tuning?.gain_pct) ?? "—"}
          </p>
          <p className="mt-1 truncate font-mono text-[11px] text-ink-2">
            {stats.bestTuning ? modelLabel(stats.bestTuning) : "—"}
          </p>
        </div>
      </div>
    </div>
  );
}
