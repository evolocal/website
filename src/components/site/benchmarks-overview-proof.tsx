"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { ModelOrgLogo } from "@/components/site/benchmarks-model-cells";
import { TuningGainBadge } from "@/components/site/benchmarks-tuning-badge";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { HardwareProfileSummary } from "@/modules/community/benchmark-entities";
import { modelLabel, type BenchmarkRow } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import { resolveModelPublishingIdentity } from "@/modules/community/model-org-logos";

interface BenchmarksOverviewProofProps {
  showdownProfile: HardwareProfileSummary | null;
  tuningHighlights: readonly UnifiedBenchmarkRow[];
  recentSubmissions: readonly BenchmarkRow[];
  locale?: Locale;
}

export function BenchmarksOverviewProof({
  showdownProfile,
  tuningHighlights,
  recentSubmissions,
  locale = DEFAULT_LOCALE,
}: BenchmarksOverviewProofProps) {
  const t = getBenchmarksHubMessages(locale);

  const fastest = showdownProfile?.engineShowdown[0]?.speed ?? 0;
  const slowest =
    showdownProfile && showdownProfile.engineShowdown.length >= 2
      ? (showdownProfile.engineShowdown[showdownProfile.engineShowdown.length - 1]?.speed ?? 0)
      : 0;
  const showdownRatio = fastest > 0 && slowest > 0 ? (fastest / slowest).toFixed(1) : null;

  return (
    <>
      {(showdownProfile || tuningHighlights.length > 0) && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {showdownProfile && (
            <div className="flex flex-col justify-between border border-rule-strong bg-paper p-5 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-lg font-normal tracking-[-0.02em] text-ink">
                      {formatHardwareDisplay(showdownProfile.key, showdownProfile.label, locale)} ·{" "}
                      <span className="text-seal">{showdownProfile.engineShowdownModel}</span>
                    </h3>
                  </div>
                  {showdownRatio && (
                    <span className="inline-flex h-6 shrink-0 items-center border border-seal bg-surface-selected px-2 py-0 font-mono text-xs leading-4 tabular-nums text-seal">
                      <span className="optical-trim">{t.overview.showdownRatio(showdownRatio)}</span>
                    </span>
                  )}
                </div>

                <div className="mt-4 space-y-3">
                  {showdownProfile.engineShowdown.map((item) => {
                    const topSpeed = showdownProfile.engineShowdown[0]?.speed ?? 1;
                    const widthPct = Math.max(8, Math.round((item.speed / topSpeed) * 100));
                    return (
                      <Link
                        key={`${item.engine}-${item.backend}`}
                        href={asRoute(
                          `${localizePath(`/benchmarks/${item.row.track}`, locale)}?run=${encodeURIComponent(item.row.key)}`,
                        )}
                        className="grid grid-cols-[116px_minmax(0,1fr)_96px] items-center gap-3 py-1 font-mono text-xs no-underline transition-colors hover:bg-surface-hover"
                      >
                        <EngineInline
                          engine={item.engine}
                          tone={item.isFastest ? "seal" : "ink"}
                          truncate
                        />
                        <span className="block h-4 border border-rule-strong bg-surface-subtle">
                          <span
                            className={cn(
                              "block h-full",
                              item.isFastest ? "bg-seal" : "bg-ink-3/45",
                            )}
                            style={{ width: `${widthPct}%` }}
                          />
                        </span>
                        <span className="text-end tabular-nums text-ink">
                          {item.speed.toFixed(1)} tok/s
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-rule pt-3 font-mono text-xs">
                <span className="text-ink-3">
                  {t.overview.runsCount(showdownProfile.totalRows)} ·{" "}
                  {t.overview.modelsCount(showdownProfile.modelCount)}
                </span>
                <Link
                  href={asRoute(
                    `${localizePath("/benchmarks/hardware", locale)}?hw=${encodeURIComponent(showdownProfile.key)}`,
                  )}
                  className="text-seal no-underline hover:underline"
                >
                  {t.overview.showdownCta}
                </Link>
              </div>
            </div>
          )}

          {tuningHighlights.length > 0 && (
            <div
              className={cn(
                "flex flex-col justify-between border border-rule-strong bg-paper p-5",
                showdownProfile ? "lg:col-span-5" : "lg:col-span-12",
              )}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="token-label text-ink-3">{t.overview.tuningKicker}</p>
                  <Link
                    href={asRoute(`${localizePath("/benchmarks/core", locale)}?tuning=tuned`)}
                    className="shrink-0 whitespace-nowrap font-mono text-xs text-seal no-underline hover:underline"
                  >
                    {t.overview.tuningViewAll}
                  </Link>
                </div>

                <div className="mt-3 divide-y divide-rule border-t border-rule">
                  {tuningHighlights.map((row) => {
                    const tuning = row.launchConfig?.tuning;
                    const title = modelLabel(row);
                    const identity = resolveModelPublishingIdentity({
                      title,
                      modelPublisher: row.meta?.model_publisher,
                      artifactPublisher: row.meta?.artifact_publisher,
                      baseModel: row.meta?.base_model,
                      sources: row.meta?.sources ?? [],
                    });
                    const hasPair =
                      tuning?.base_tps !== undefined && tuning?.tuned_tps !== undefined;
                    return (
                      <Link
                        key={row.key}
                        href={asRoute(
                          `${localizePath(`/benchmarks/${row.track}`, locale)}?run=${encodeURIComponent(row.key)}`,
                        )}
                        className="flex items-center justify-between gap-3 py-3 no-underline transition-colors hover:bg-surface-hover"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ModelOrgLogo org={identity.org} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate text-sm text-ink">{title}</div>
                            <div className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-ink-3">
                              <EngineInline engine={row.engine} className="shrink-0" />
                              <span aria-hidden="true" className="shrink-0">·</span>
                              <span className="truncate">
                                {hasPair &&
                                tuning?.base_tps !== undefined &&
                                tuning?.tuned_tps !== undefined
                                  ? `${tuning.base_tps.toFixed(1)} → ${tuning.tuned_tps.toFixed(1)} tok/s`
                                  : row.hardwareLabel}
                              </span>
                            </div>
                          </div>
                        </div>
                        {tuning && <TuningGainBadge tuning={tuning} locale={locale} />}
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="grid grid-cols-1 border border-ink bg-paper lg:grid-cols-12">
        <div className="flex flex-col justify-between p-6 lg:col-span-7">
          <div>
            <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink">
              <Link
                href={asRoute(localizePath("/benchmarks/pelican", locale))}
                className="text-ink no-underline hover:text-seal"
              >
                {t.tracks.pelican.title}
              </Link>
            </h2>
            <p className="mt-2 max-w-[60ch] text-sm leading-6 text-ink-2">
              {t.tracks.pelican.tagline}
            </p>
            <p
              data-overview-track-workload="pelican"
              className="mt-2 max-w-[60ch] font-mono text-xs leading-5 text-ink-3"
            >
              {t.tracks.pelican.predictsWorkload}
            </p>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link
              href={asRoute(localizePath("/benchmarks/pelican", locale))}
              className="inline-flex h-9 items-center gap-2 bg-ink px-4 font-mono text-xs leading-4 text-paper no-underline transition-colors hover:bg-seal hover:text-paper"
            >
              <span className="optical-trim">{t.overview.enterPelican}</span>
              <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            </Link>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-3">
              {t.overview.pelicanTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex h-7 items-center border border-rule px-2 py-0 leading-4"
                >
                  <span className="optical-trim">{tag}</span>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-center border-t border-rule-strong bg-surface-subtle p-6 lg:col-span-5 lg:border-t-0 lg:border-s">
          <p className="token-label text-ink-3">{t.overview.pelicanPromptLabel}</p>
          <div className="mt-3 border border-rule-strong bg-paper p-4 font-mono text-xs leading-6 text-ink">
            <span className="me-2 text-seal">&gt;</span>
            Generate an animated SVG of a pelican riding a bicycle.
          </div>
        </div>
      </section>

      {recentSubmissions.length > 0 && (
        <section className="border-t border-rule-strong pt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="token-label text-ink-3">{t.overview.recentKicker}</p>
            <Link
              href={asRoute(localizePath("/benchmarks/submissions", locale))}
              className="font-mono text-xs text-seal no-underline hover:underline"
            >
              {t.overview.recentViewAll}
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {recentSubmissions.map((row) => (
              <li
                key={row.key}
                className="flex flex-wrap items-center justify-between gap-2 py-2 font-mono text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-ink-3 tabular-nums">{row.date.slice(0, 10)}</span>
                  <span className="inline-flex h-5 items-center border border-rule bg-surface-subtle px-2 py-0 text-[11px] leading-4 text-ink-2">
                    <span className="optical-trim">{row.suite}</span>
                  </span>
                  <span className="truncate font-sans text-sm text-ink">{modelLabel(row)}</span>
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className="truncate text-ink-3">{row.hardwareLabel}</span>
                    <span aria-hidden="true" className="shrink-0 text-ink-3">·</span>
                    <EngineInline engine={row.engine} className="shrink-0" />
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-3 tabular-nums">
                  <span className="text-ink">
                    {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                  </span>
                  <span className="text-ink-2">
                    {row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}
                  </span>
                  {row.submitter && (
                    <Link
                      href={asRoute(
                        localizePath(`/u?login=${encodeURIComponent(row.submitter)}`, locale),
                      )}
                      className="text-seal no-underline hover:underline"
                    >
                      @{row.submitter}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
