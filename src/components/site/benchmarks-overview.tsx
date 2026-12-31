"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { ModelOrgLogo } from "@/components/site/benchmarks-model-cells";
import { BenchmarksOverviewHero } from "@/components/site/benchmarks-overview-hero";
import { BenchmarksOverviewProof } from "@/components/site/benchmarks-overview-proof";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { buildBenchmarkOverview } from "@/modules/community/benchmark-entities";
import { resolveLegacyBenchmarksRedirect } from "@/modules/community/benchmark-legacy-redirect";
import { modelLabel } from "@/modules/community/benchmark-rows";
import {
  BENCHMARK_TRACK_SPECS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  type UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import { formatLatency } from "@/modules/community/metric-format";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";

function formatPodiumSummary(row: UnifiedBenchmarkRow, track: ScoredTrackSlug): {
  primary: string;
  meta: string;
  barPct: number;
} {
  const passPct = row.passRate !== null ? Math.round(row.passRate * 100) : 0;
  if (track === "agent" && row.agentMetrics) {
    const warm =
      row.agentMetrics.warm_ttft_p50_ms !== null
        ? `Warm ${formatLatency(row.agentMetrics.warm_ttft_p50_ms)}`
        : "";
    const decode = row.agentMetrics.decode_tps_median ?? row.speed;
    return {
      primary: decode !== null ? `${decode.toFixed(1)} tok/s` : "—",
      meta: warm,
      barPct: passPct,
    };
  }
  if (track === "os-ops") {
    const win = row.categoryScores?.os_windows?.passRate;
    const lin = row.categoryScores?.os_linux?.passRate;
    const mac = row.categoryScores?.os_macos?.passRate;
    const parts: string[] = [];
    if (win !== undefined) parts.push(`W ${Math.round(win * 100)}%`);
    if (lin !== undefined) parts.push(`L ${Math.round(lin * 100)}%`);
    if (mac !== undefined) parts.push(`M ${Math.round(mac * 100)}%`);
    return {
      primary: row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—",
      meta: parts.join(" · "),
      barPct: passPct,
    };
  }
  if (track === "vision") {
    const ocr = row.categoryScores?.vision_ocr?.passRate;
    return {
      primary: row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—",
      meta: ocr !== undefined ? `OCR ${Math.round(ocr * 100)}%` : "",
      barPct: passPct,
    };
  }
  return {
    primary: row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—",
    meta: row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "",
    barPct: passPct,
  };
}

export function BenchmarksOverviewView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const router = useRouter();
  const t = getBenchmarksHubMessages(locale);

  useEffect(() => {
    const target = resolveLegacyBenchmarksRedirect(
      window.location.search,
      window.location.hash,
      locale,
    );
    if (target) {
      router.replace(asRoute(target));
    }
  }, [locale, router]);

  const {
    official,
    artifactMeta: meta,
    securityPolicy,
    community,
    status,
    error,
  } = useBenchmarkData(officialBenchmarks, artifactMeta, {
    initialCatalogSha256: officialCatalogSha256,
    initialSecurityPolicy,
    loadCommunity: true,
  });

  const dataset = useMemo(
    () =>
      buildUnifiedDataset({
        official,
        aggregates: community.aggregates,
        submissions: community.submissions,
        artifactMeta: meta,
        securityPolicy: securityPolicy ?? initialSecurityPolicy,
      }),
    [official, community, meta, securityPolicy, initialSecurityPolicy],
  );

  const overview = useMemo(() => buildBenchmarkOverview(dataset), [dataset]);

  const trackCounts = useMemo(
    () => ({
      core: dataset.unifiedByTrack.core.length,
      vision: dataset.unifiedByTrack.vision.length,
      "os-ops": dataset.unifiedByTrack["os-ops"].length,
      agent: dataset.unifiedByTrack.agent.length,
    }),
    [dataset.unifiedByTrack],
  );

  const populatedPodiums = useMemo(
    () => overview.podiums.filter((p) => p.totalRows > 0),
    [overview.podiums],
  );
  const openPodiums = useMemo(
    () => overview.podiums.filter((p) => p.totalRows === 0),
    [overview.podiums],
  );
  const showdownProfile = useMemo(
    () => overview.topHardware.find((hw) => hw.engineShowdown.length >= 2) ?? null,
    [overview.topHardware],
  );

  return (
    <BenchmarksShell
      active="overview"
      locale={locale}
      communityError={status === "error" ? (error ?? "") : null}
      counts={{
        official: overview.officialTotal,
        community: overview.communityTotal,
        byTrack: trackCounts,
        syncing: status === "loading",
      }}
    >
      <div className="space-y-8">
        <BenchmarksOverviewHero
          coreRows={dataset.unifiedByTrack.core}
          allRows={dataset.allUnified}
          topHardware={overview.topHardware}
          locale={locale}
        />

        <section aria-label={t.overview.tracksHeading} className="space-y-4">
          {populatedPodiums.length > 0 && (
            <div>
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <p className="token-label text-ink-3">{t.overview.activeTracksHeading}</p>
              </div>
              <div
                className={cn(
                  "grid grid-cols-1 gap-4",
                  populatedPodiums.length >= 2 && "lg:grid-cols-2",
                )}
              >
                {populatedPodiums.map((podium) => {
                  const trackCopy = t.tracks[podium.track];
                  const spec = BENCHMARK_TRACK_SPECS[podium.track];
                  return (
                    <article
                      key={podium.track}
                      data-overview-track={podium.track}
                      className="flex flex-col justify-between border border-ink bg-paper"
                    >
                      <div>
                        <div className="border-b border-rule-strong bg-surface-subtle px-5 py-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h2 className="text-xl font-normal tracking-[-0.02em] text-ink">
                                <Link
                                  href={asRoute(localizePath(`/benchmarks/${podium.track}`, locale))}
                                  className="text-ink no-underline hover:text-seal"
                                >
                                  {trackCopy.title}
                                </Link>
                              </h2>
                            </div>
                            <span className="inline-flex h-6 shrink-0 items-center border border-seal bg-surface-selected px-2 py-0 font-mono text-xs leading-4 tabular-nums text-seal">
                              <span className="optical-trim">{t.overview.runsCount(podium.totalRows)}</span>
                            </span>
                          </div>
                          <p className="mt-2 text-xs leading-5 text-ink-2">{trackCopy.tagline}</p>
                          <p
                            data-overview-track-workload={podium.track}
                            className="mt-1 font-mono text-[11px] leading-4 text-ink-3"
                          >
                            {trackCopy.predictsWorkload}
                          </p>
                        </div>

                        <ol className="divide-y divide-rule px-5">
                          {podium.topRows.map((row, idx) => {
                            const metric = formatPodiumSummary(row, podium.track);
                            const title = modelLabel(row);
                            const identity = resolveModelPublishingIdentity({
                              title,
                              modelPublisher: row.meta?.model_publisher,
                              artifactPublisher: row.meta?.artifact_publisher,
                              baseModel: row.meta?.base_model,
                              sources: row.meta?.sources ?? [],
                            });
                            return (
                              <li key={row.key}>
                                <Link
                                  href={asRoute(
                                    `${localizePath(`/benchmarks/${podium.track}`, locale)}?run=${encodeURIComponent(row.key)}`,
                                  )}
                                  className="flex items-center justify-between gap-3 py-3 no-underline transition-colors hover:bg-surface-hover"
                                >
                                  <div className="flex min-w-0 items-center gap-3">
                                    <span
                                      className={cn(
                                        "w-5 shrink-0 font-mono text-xs tabular-nums",
                                        idx === 0 ? "text-seal" : "text-ink-3",
                                      )}
                                    >
                                      {String(idx + 1).padStart(2, "0")}
                                    </span>
                                    <ModelOrgLogo org={identity.org} size="sm" />
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="truncate text-sm leading-5 text-ink">{title}</span>
                                        {row.meta?.quantization && (
                                          <span className="hidden h-5 shrink-0 items-center border border-rule bg-surface-subtle px-inset-micro-tight-x font-mono text-[10px] leading-4 text-ink-3 sm:inline-flex">
                                            <span className="optical-trim">{row.meta.quantization}</span>
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-1 flex min-w-0 items-center gap-1 font-mono text-[11px] text-ink-3">
                                        <EngineInline engine={row.engine} className="shrink-0" />
                                        {metric.meta && (
                                          <>
                                            <span aria-hidden="true" className="shrink-0">·</span>
                                            <span className="truncate">{metric.meta}</span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-3">
                                    <span
                                      aria-hidden="true"
                                      className="hidden h-1 w-16 bg-rule sm:block"
                                    >
                                      <span
                                        className={cn(
                                          "block h-full",
                                          idx === 0 ? "bg-seal" : "bg-ink-2",
                                        )}
                                        style={{ width: `${metric.barPct}%` }}
                                      />
                                    </span>
                                    <span className="w-16 text-end font-mono text-sm tabular-nums text-ink">
                                      {metric.primary}
                                    </span>
                                  </div>
                                </Link>
                              </li>
                            );
                          })}
                        </ol>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule-strong px-5 py-3 font-mono text-xs">
                        <div className="flex flex-wrap items-center gap-3 text-ink-3">
                          {spec.supportedViews.map((mode) => (
                            <Link
                              key={mode}
                              href={asRoute(
                                mode === "table"
                                  ? localizePath(`/benchmarks/${podium.track}`, locale)
                                  : `${localizePath(`/benchmarks/${podium.track}`, locale)}?view=${mode}`,
                              )}
                              className="text-ink-2 no-underline hover:text-seal hover:underline"
                            >
                              {t.controls.viewModeLabels[mode]}
                            </Link>
                          ))}
                        </div>
                        <Link
                          href={asRoute(localizePath(`/benchmarks/${podium.track}`, locale))}
                          className="shrink-0 text-seal no-underline hover:underline"
                        >
                          {t.overview.enterTrack}
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {openPodiums.length > 0 && (
            <div className="border border-rule-strong bg-surface-subtle">
              <div className="flex items-center justify-between border-b border-rule px-5 py-2">
                <p className="token-label text-ink-3">{t.overview.openTracksHeading}</p>
              </div>
              <div
                className={cn(
                  "grid grid-cols-1 divide-y divide-rule",
                  openPodiums.length >= 2 && "lg:grid-cols-2 lg:divide-x lg:divide-y-0",
                )}
              >
                {openPodiums.map((podium) => {
                  const trackCopy = t.tracks[podium.track];
                  return (
                    <div
                      key={podium.track}
                      data-overview-track={podium.track}
                      className="flex items-center justify-between gap-4 px-5 py-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-normal text-ink">{trackCopy.title}</h3>
                          <span className="inline-flex h-5 shrink-0 items-center border border-rule-strong bg-paper px-2 py-0 font-mono text-[11px] leading-4 text-ink-3">
                            <span className="optical-trim">{t.overview.openTracksBadge}</span>
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-ink-2">{trackCopy.tagline}</p>
                        <p
                          data-overview-track-workload={podium.track}
                          className="mt-1 truncate font-mono text-[11px] text-ink-3"
                        >
                          {trackCopy.predictsWorkload}
                        </p>
                      </div>
                      <Link
                        href={asRoute(localizePath(`/benchmarks/${podium.track}`, locale))}
                        className="shrink-0 font-mono text-xs text-seal no-underline hover:underline"
                      >
                        {t.overview.openTracksCta}
                      </Link>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <BenchmarksOverviewProof
          showdownProfile={showdownProfile}
          tuningHighlights={overview.tuningHighlights}
          recentSubmissions={overview.recentSubmissions}
          locale={locale}
        />
      </div>

      <BenchmarksCompareTray rowsByKey={dataset.rowsByKey} locale={locale} />
    </BenchmarksShell>
  );
}
