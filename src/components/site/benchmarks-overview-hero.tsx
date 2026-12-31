"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  BaseModelOriginInline,
  ModelOrgLogo,
} from "@/components/site/benchmarks-model-cells";
import {
  BenchmarksOverviewFrontier,
  type HeroStatsSummary,
} from "@/components/site/benchmarks-overview-frontier";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { HardwareProfileSummary } from "@/modules/community/benchmark-entities";
import {
  matchesMemoryBucket,
  memoryBucketCeilingGb,
  type HardwareMemoryBucket,
} from "@/modules/community/benchmark-hardware-taxonomy";
import { filterQualityFloorRows } from "@/modules/community/benchmark-quality-floor";
import { modelLabel } from "@/modules/community/benchmark-rows";
import { rankTopPicks } from "@/modules/community/benchmark-top-picks";
import { CORE_CATEGORY_KEYS } from "@/modules/community/benchmark-tracks";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";

const HERO_BUCKETS: readonly HardwareMemoryBucket[] = ["le8", "le16", "le24", "le48", "le64"];

type HeroLens =
  | { kind: "all" }
  | { kind: "hardware"; key: string; label: string }
  | { kind: "memory"; bucket: HardwareMemoryBucket };

function compactHardwareChipLabel(raw: string): string {
  const withoutPlus = raw.split(/\s*\+\s*/)[0]?.trim() || raw;
  return withoutPlus.replace(/^Intel\s+Core\s+/i, "Core ");
}

function HeroMiniSparkline({ row }: { row: UnifiedBenchmarkRow }) {
  const scores = row.categoryScores;
  if (!scores) return null;
  const vals = CORE_CATEGORY_KEYS.map((k) => scores[k]?.passRate ?? null);
  if (vals.every((v) => v === null)) return null;
  return (
    <span aria-hidden="true" className="inline-flex h-3 items-end gap-1">
      {vals.map((val, idx) => {
        const pct = val !== null ? Math.max(20, Math.round(val * 100)) : 0;
        const high = val !== null && val >= 0.92;
        return (
          <span
            key={CORE_CATEGORY_KEYS[idx]}
            className={cn("w-1", high ? "bg-seal" : "bg-ink-3/45")}
            style={{ height: val !== null ? `${pct}%` : "2px" }}
          />
        );
      })}
    </span>
  );
}

interface BenchmarksOverviewHeroProps {
  coreRows: readonly UnifiedBenchmarkRow[];
  allRows: readonly UnifiedBenchmarkRow[];
  topHardware: readonly HardwareProfileSummary[];
  locale?: Locale;
}

export function BenchmarksOverviewHero({
  coreRows,
  allRows,
  topHardware,
  locale = DEFAULT_LOCALE,
}: BenchmarksOverviewHeroProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.overview;
  const [lens, setLens] = useState<HeroLens>({ kind: "all" });
  const [hoveredRunKey, setHoveredRunKey] = useState<string | null>(null);

  const primaryPool = coreRows.length > 0 ? coreRows : allRows;

  const filteredPool = useMemo(() => {
    if (lens.kind === "all") return primaryPool;
    if (lens.kind === "hardware") {
      return primaryPool.filter((row) => row.hardwareKey === lens.key);
    }
    return primaryPool.filter((row) =>
      matchesMemoryBucket(
        row.hardwareProfile,
        row.peakMemBytes,
        row.peakGpuMemBytes,
        lens.bucket,
        row.meta,
      ),
    );
  }, [primaryPool, lens]);

  const filteredAllTracks = useMemo(() => {
    if (lens.kind === "all") return allRows;
    if (lens.kind === "hardware") {
      return allRows.filter((row) => row.hardwareKey === lens.key);
    }
    return allRows.filter((row) =>
      matchesMemoryBucket(
        row.hardwareProfile,
        row.peakMemBytes,
        row.peakGpuMemBytes,
        lens.bucket,
        row.meta,
      ),
    );
  }, [allRows, lens]);

  const qualifiedPool = useMemo(() => filterQualityFloorRows(filteredPool), [filteredPool]);
  const qualifiedAllTracks = useMemo(
    () => filterQualityFloorRows(filteredAllTracks),
    [filteredAllTracks],
  );

  const targetMemoryGb = useMemo(() => {
    if (lens.kind === "memory") return memoryBucketCeilingGb(lens.bucket);
    if (lens.kind === "hardware") {
      const matched = topHardware.find((hw) => hw.key === lens.key);
      return matched?.classified.budgetGb ?? qualifiedPool.rows[0]?.hardwareProfile.budgetGb ?? null;
    }
    return null;
  }, [lens, topHardware, qualifiedPool.rows]);

  const topPicks = useMemo(
    () =>
      rankTopPicks(qualifiedPool.rows, {
        limit: 3,
        dedupeByArtifact: true,
        dedupeByFamily: true,
        targetMemoryGb,
        evidencePool: allRows,
      }),
    [qualifiedPool.rows, targetMemoryGb, allRows],
  );

  const stats: HeroStatsSummary = useMemo(() => {
    let bestPass: UnifiedBenchmarkRow | null = null;
    let bestSpeed: UnifiedBenchmarkRow | null = null;
    let bestTuning: UnifiedBenchmarkRow | null = null;
    for (const row of qualifiedAllTracks.rows) {
      if (
        row.passRate !== null &&
        (bestPass === null || (bestPass.passRate ?? -1) < row.passRate)
      ) {
        bestPass = row;
      }
      if (row.speed !== null && (bestSpeed === null || (bestSpeed.speed ?? -1) < row.speed)) {
        bestSpeed = row;
      }
      const gain = row.launchConfig?.tuning?.gain_pct;
      const curGain = bestTuning?.launchConfig?.tuning?.gain_pct;
      if (typeof gain === "number" && gain > 0 && (curGain === undefined || gain > curGain)) {
        bestTuning = row;
      }
    }
    return {
      bestPass,
      bestSpeed,
      bestTuning,
      modelCount: new Set(qualifiedPool.rows.map((r) => r.artifactId)).size,
    };
  }, [qualifiedAllTracks.rows, qualifiedPool.rows]);

  const activeLensLabel =
    lens.kind === "all"
      ? t.lensAll
      : lens.kind === "hardware"
        ? formatHardwareDisplay(lens.key, lens.label, locale)
        : hub.controls.memoryBuckets[lens.bucket];

  const primaryCtaHref =
    lens.kind === "hardware"
      ? `${localizePath("/benchmarks/hardware", locale)}?hw=${encodeURIComponent(lens.key)}`
      : lens.kind === "memory"
        ? `${localizePath("/benchmarks/core", locale)}?mem=${lens.bucket}`
        : localizePath("/benchmarks/core", locale);

  const primaryCtaLabel =
    lens.kind === "hardware"
      ? t.exploreHardware(activeLensLabel)
      : lens.kind === "memory"
        ? t.exploreMemory(activeLensLabel)
        : t.exploreAllCore(coreRows.length);

  return (
    <section data-overview-hero="true" className="border border-ink bg-paper">
      <div className="flex flex-col gap-2 border-b border-ink bg-surface-subtle px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible">
          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">
            {hub.controls.hardwareLensLabel}
          </span>
          <button
            type="button"
            aria-pressed={lens.kind === "all"}
            onClick={() => setLens({ kind: "all" })}
            className={cn(
              "inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap border px-3 py-0 font-mono text-xs leading-4 transition-colors",
              lens.kind === "all"
                ? "border-ink bg-ink text-paper"
                : "border-rule-strong bg-paper text-ink hover:border-ink",
            )}
          >
            <span className="optical-trim">{t.lensAll}</span>
          </button>
          {topHardware.slice(0, 3).map((hw) => {
            const active = lens.kind === "hardware" && lens.key === hw.key;
            const fullLabel = formatHardwareDisplay(hw.key, hw.label, locale);
            return (
              <button
                key={hw.key}
                type="button"
                title={fullLabel}
                aria-pressed={active}
                onClick={() => setLens({ kind: "hardware", key: hw.key, label: hw.label })}
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap border px-3 py-0 font-mono text-xs leading-4 transition-colors",
                  active
                    ? "border-ink bg-ink text-paper"
                    : "border-rule-strong bg-paper text-ink hover:border-ink",
                )}
              >
                <span className="optical-trim whitespace-nowrap">{compactHardwareChipLabel(fullLabel)}</span>
                <span className={cn("optical-trim tabular-nums", active ? "text-paper/70" : "text-ink-3")}>
                  {hw.totalRows}
                </span>
              </button>
            );
          })}
          {HERO_BUCKETS.map((bucket) => {
            const active = lens.kind === "memory" && lens.bucket === bucket;
            return (
              <button
                key={bucket}
                type="button"
                aria-pressed={active}
                onClick={() => setLens({ kind: "memory", bucket })}
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap border px-2 py-0 font-mono text-xs leading-4 transition-colors",
                  active
                    ? "border-seal bg-surface-selected text-seal"
                    : "border-rule bg-paper text-ink-2 hover:border-ink hover:text-ink",
                )}
              >
                <span className="optical-trim">{hub.controls.memoryBuckets[bucket]}</span>
              </button>
            );
          })}
        </div>
        <Link
          href={asRoute(localizePath("/benchmarks/hardware", locale))}
          className="shrink-0 self-start font-mono text-xs text-seal no-underline hover:underline sm:self-auto"
        >
          {t.allHardwareButton}
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12">
        <BenchmarksOverviewFrontier
          activeLensLabel={activeLensLabel}
          filteredPool={qualifiedPool.rows}
          hiddenLowCount={qualifiedPool.hiddenCount}
          stats={stats}
          hoveredId={hoveredRunKey}
          onHoverChange={setHoveredRunKey}
          locale={locale}
        />

        <div className="flex flex-col justify-between border-t border-ink bg-paper lg:col-span-5 lg:border-t-0 lg:border-s">
          <div>
            <div className="border-b border-rule-strong px-5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-ink">{t.picksHeading}</span>
                <span className="font-mono text-[11px] tabular-nums text-ink-3">
                  {topPicks.length} / {stats.modelCount}
                </span>
              </div>
              <p className="mt-1 font-mono text-[10px] text-ink-3" data-picks-criteria="true">
                {t.picksCriteria}
              </p>
            </div>

            {topPicks.length === 0 ? (
              <div className="px-5 py-10 font-mono text-xs text-ink-3">{t.picksEmpty}</div>
            ) : (
              <ol className="divide-y divide-rule">
                {topPicks.map(({ row, score }, idx) => {
                  const title = modelLabel(row);
                  const identity = resolveModelPublishingIdentity({
                    title,
                    modelPublisher: row.meta?.model_publisher,
                    artifactPublisher: row.meta?.artifact_publisher,
                    baseModel: row.meta?.base_model,
                    sources: row.meta?.sources ?? [],
                  });
                  const scorePct = Math.max(0, Math.min(100, Math.round(score.composite)));
                  const mem =
                    score.footprintGb !== null
                      ? Math.round(score.footprintGb * 1024 ** 3)
                      : (row.peakGpuMemBytes ?? row.peakMemBytes);
                  const isLinkedHover = hoveredRunKey === row.key;
                  return (
                    <li key={row.key}>
                      <Link
                        href={asRoute(
                          `${localizePath(`/benchmarks/${row.track}`, locale)}?run=${encodeURIComponent(row.key)}`,
                        )}
                        onMouseEnter={() => setHoveredRunKey(row.key)}
                        onFocus={() => setHoveredRunKey(row.key)}
                        onMouseLeave={() =>
                          setHoveredRunKey((cur) => (cur === row.key ? null : cur))
                        }
                        onBlur={() => setHoveredRunKey((cur) => (cur === row.key ? null : cur))}
                        data-top-pick-active={isLinkedHover ? "true" : "false"}
                        className={cn(
                          "block border-s-2 px-5 py-5 no-underline transition-colors duration-150",
                          isLinkedHover
                            ? "border-s-seal bg-surface-selected"
                            : "border-s-transparent hover:bg-surface-hover",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <span
                              className={cn(
                                "mt-1 w-5 shrink-0 font-mono text-xs tabular-nums",
                                idx === 0 ? "text-seal" : "text-ink-3",
                              )}
                            >
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <ModelOrgLogo org={identity.org} size="sm" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm leading-5 text-ink">{title}</span>
                                {row.meta?.quantization && (
                                  <span className="inline-flex h-5 shrink-0 items-center border border-rule bg-surface-subtle px-inset-micro-tight-x font-mono text-[11px] leading-4 text-ink-2">
                                    <span className="optical-trim">{row.meta.quantization}</span>
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 truncate font-mono text-[11px] text-ink-2 tabular-nums">
                                <span>
                                  {row.passRate !== null
                                    ? `${(row.passRate * 100).toFixed(1)}%`
                                    : "—"}
                                </span>
                                {row.speed !== null ? ` · ${row.speed.toFixed(1)} tok/s` : ""}
                                {mem !== null ? ` · ${formatBytes(mem)}` : ""}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-ink-3">
                                <span className="text-seal">{row.engine}</span>
                                {identity.derived && (
                                  <BaseModelOriginInline
                                    origin={identity.derived}
                                    locale={locale}
                                    compact
                                  />
                                )}
                                <span className="truncate">
                                  {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-end">
                            <div
                              className={cn(
                                "font-mono text-lg leading-none tabular-nums",
                                idx === 0 ? "text-seal" : "text-ink",
                              )}
                            >
                              {score.composite.toFixed(1)}
                            </div>
                            <p className="mt-1 font-mono text-[10px] leading-none text-ink-3">
                              {t.picksScoreLabel}
                            </p>
                            <div className="mt-2 flex justify-end">
                              <HeroMiniSparkline row={row} />
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 h-1 w-full bg-rule">
                          <div
                            key={`${activeLensLabel}-${row.key}`}
                            className={cn(
                              "frontier-bar-grow h-full transition-[width,background-color] duration-300 ease-out",
                              idx === 0 || isLinkedHover ? "bg-seal" : "bg-ink",
                            )}
                            style={{ width: `${scorePct}%`, animationDelay: `${idx * 60}ms` }}
                          />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          <div className="border-t border-rule-strong bg-surface-subtle p-4">
            <Link
              href={asRoute(primaryCtaHref)}
              className="group flex h-10 w-full items-center justify-between bg-ink px-4 font-mono text-xs leading-4 text-paper no-underline transition-colors hover:bg-seal hover:text-paper"
            >
              <span className="truncate">{primaryCtaLabel}</span>
              <ArrowRight
                size={14}
                strokeWidth={1.5}
                aria-hidden="true"
                className="shrink-0 transition-transform duration-150 group-hover:translate-x-1"
              />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
