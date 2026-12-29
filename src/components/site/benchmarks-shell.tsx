"use client";

import { ArrowUpRight, Terminal, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { InferYardGuide } from "@/components/site/benchmarks-inferyard";
import { resolveCommunityErrorMessage } from "@/components/site/use-benchmark-data";
import { ButtonLink } from "@/components/ui/button";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  getBenchmarksHubMessages,
  type BenchmarksSectionNav,
} from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { TRACK_SLUGS, type TrackSlug } from "@/modules/community/benchmark-tracks";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";

interface BenchmarksHubCatalogProps {
  officialBenchmarks?: OfficialBenchmarkEntry[];
  artifactMeta?: Record<string, CatalogArtifactMeta>;
  officialCatalogSha256?: string | null;
}

interface BenchmarksHubPresentationProps {
  securityPolicy?: ModelSecurityPolicy | null;
  locale?: Locale;
}

export type BenchmarksHubViewProps = BenchmarksHubCatalogProps & BenchmarksHubPresentationProps;

export interface BenchmarksShellCounts {
  official: number;
  community: number;
  byTrack?: Partial<Record<TrackSlug, number>>;
  syncing?: boolean;
}

export function BenchmarksShell({
  active,
  locale = DEFAULT_LOCALE,
  counts,
  communityError = null,
  children,
}: {
  active: BenchmarksSectionNav;
  locale?: Locale;
  counts?: BenchmarksShellCounts;
  communityError?: string | null;
  children: ReactNode;
}) {
  const t = getBenchmarksHubMessages(locale);
  const resolvedCommunityError =
    communityError !== null
      ? resolveCommunityErrorMessage(
          communityError || null,
          getBenchmarksMessages(locale).community.loadErrorFallback,
        )
      : null;
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (!guideOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGuideOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [guideOpen]);

  const primaryItems: Array<{
    id: BenchmarksSectionNav;
    label: string;
    href: string;
    count?: number;
  }> = [
    {
      id: "overview",
      label: t.shell.navOverview,
      href: localizePath("/benchmarks", locale),
    },
    ...TRACK_SLUGS.map((slug) => ({
      id: slug,
      label: t.tracks[slug].navLabel,
      href: localizePath(`/benchmarks/${slug}`, locale),
      count: counts?.byTrack?.[slug],
    })),
  ];

  const secondaryItems: Array<{
    id: BenchmarksSectionNav;
    label: string;
    href: string;
  }> = [
    {
      id: "hardware",
      label: t.shell.navHardware,
      href: localizePath("/benchmarks/hardware", locale),
    },
    {
      id: "submissions",
      label: t.shell.navSubmissions,
      href: localizePath("/benchmarks/submissions", locale),
    },
  ];

  return (
    <section className="page-container pt-4 pb-16 sm:pt-6 lg:pt-8">
      <header className="flex flex-wrap items-end justify-between gap-rel-group pb-4">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-[1.2] font-normal tracking-[-0.02em] text-balance text-ink sm:text-[34px]">
            {t.shell.heading}
          </h1>
          <p className="mt-1 max-w-[68ch] text-sm leading-5 text-pretty text-ink-2">
            {t.shell.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-rel-tight">
          {counts && (
            <span className="me-1 font-mono text-xs tabular-nums text-ink-3">
              {counts.syncing
                ? t.shell.communitySyncing
                : t.shell.summaryCounts(counts.official, counts.community)}
            </span>
          )}
          <button
            type="button"
            data-open-inferyard-guide="true"
            onClick={() => setGuideOpen(true)}
            className="inline-flex h-8 cursor-pointer items-center gap-rel-tight bg-ink px-inset-control-compact-x font-mono text-xs text-paper transition-colors hover:bg-transparent hover:text-ink hover:outline hover:outline-ink"
          >
            <Terminal size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>{t.shell.participateButton}</span>
          </button>
          <ButtonLink
            href={asRoute(localizePath("/me", locale))}
            variant="outline"
            size="sm"
            className="h-8 gap-rel-atomic border-rule-strong text-xs tracking-normal text-ink normal-case hover:border-ink"
          >
            <span>{t.shell.manageSubmissions}</span>
            <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </ButtonLink>
        </div>
      </header>

      <nav
        aria-label={t.shell.navAria}
        data-benchmarks-track-nav="true"
        className="mb-6 flex flex-nowrap items-stretch justify-between overflow-x-auto border-y border-rule-strong border-t-ink bg-paper"
      >
        <div className="flex shrink-0 flex-nowrap items-stretch">
          {primaryItems.map((item) => {
            const isActive = active === item.id;
            return (
              <Link
                key={item.id}
                href={asRoute(item.href)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative inline-flex items-baseline gap-rel-atomic px-inset-control-compact-x py-inset-row-y text-sm whitespace-nowrap no-underline transition-colors duration-150",
                  isActive
                    ? "bg-surface-selected text-ink"
                    : "text-ink-2 hover:bg-surface-hover hover:text-ink",
                )}
              >
                <span>{item.label}</span>
                {typeof item.count === "number" && (
                  <span
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      isActive ? "text-seal" : "text-ink-3",
                    )}
                  >
                    {item.count}
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] bg-seal"
                  />
                )}
              </Link>
            );
          })}
        </div>

        <div className="flex shrink-0 flex-nowrap items-stretch border-s border-rule">
          {secondaryItems.map((item) => {
            const isActive = active === item.id;
            return (
              <Link
                key={item.id}
                href={asRoute(item.href)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative inline-flex items-center px-inset-control-compact-x py-inset-row-y font-mono text-xs whitespace-nowrap no-underline transition-colors duration-150",
                  isActive
                    ? "bg-surface-selected text-ink"
                    : "text-ink-2 hover:bg-surface-hover hover:text-ink",
                )}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] bg-seal"
                  />
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {resolvedCommunityError && (
        <div
          role="alert"
          data-community-load-error="true"
          className="mb-4 border border-rule-strong bg-surface-subtle px-4 py-2 font-mono text-xs text-ink-2"
        >
          {resolvedCommunityError}
        </div>
      )}

      {children}

      {guideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.shell.guideDrawerHeading}
          className="fixed inset-0 z-[400] flex justify-end bg-scrim"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col border-s border-ink bg-paper"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-rel-group border-b border-rule-strong px-inset-surface py-inset-nested">
              <div>
                <p className="token-label text-ink-3">INFERYARD</p>
                <h2 className="mt-1 text-xl font-normal tracking-[-0.02em] text-ink">
                  {t.shell.guideDrawerHeading}
                </h2>
                <p className="mt-1 text-xs text-ink-2">{t.shell.guideDrawerSub}</p>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label={t.shell.closeDrawer}
                className="inline-flex h-8 cursor-pointer items-center gap-1 border border-rule-strong px-2 font-mono text-xs text-ink-2 hover:border-ink hover:text-ink"
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>{t.shell.closeDrawer}</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-inset-surface py-inset-surface [&>aside]:border-t-0 [&>aside]:ps-0 [&>aside]:pt-0">
              <InferYardGuide locale={locale} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
