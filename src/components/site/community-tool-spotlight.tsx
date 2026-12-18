import Link from "next/link";
import { ArrowUpRight, Star } from "lucide-react";

import { ToolLogo } from "@/components/site/tool-logo";
import { platformSummary, shortLicense } from "@/components/site/tool-row";
import { ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { CropMarks } from "@/components/ui/crop-marks";
import { Tag } from "@/components/ui/tag";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { INFERYARD_REPO_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { Platform } from "@/modules/content/contracts";
import { localizeToolListItem } from "@/modules/i18n/catalog";

export const COMMUNITY_SPOTLIGHT_SLUG = "inferyard";

export interface CommunitySpotlightTool {
  slug: string;
  name: string;
  tagline: string;
  license: string;
  platforms: readonly Platform[];
  websiteUrl: string;
  repoUrl: string | null;
  stars: number | null;
}

export function getCommunitySpotlightFallback(locale: Locale = DEFAULT_LOCALE): CommunitySpotlightTool {
  return {
    slug: COMMUNITY_SPOTLIGHT_SLUG,
    name: "InferYard",
    tagline: getContentMessages(locale).spotlight.fallbackTagline,
    license: "MIT",
    platforms: ["macos", "windows", "linux"],
    websiteUrl: INFERYARD_REPO_URL,
    repoUrl: INFERYARD_REPO_URL,
    stars: null,
  };
}

export const COMMUNITY_SPOTLIGHT_FALLBACK: CommunitySpotlightTool = getCommunitySpotlightFallback("en");

export function CommunityToolSpotlight({
  tool,
  locale = DEFAULT_LOCALE,
}: {
  tool: CommunitySpotlightTool | null;
  locale?: Locale;
}) {
  const t = getContentMessages(locale).spotlight;
  const rawItem = tool ?? getCommunitySpotlightFallback(locale);
  const item = localizeToolListItem(rawItem, locale);
  const hasDetailPage = tool !== null;
  const detailHref = asRoute(localizePath(`/tools/${item.slug}`, locale));
  const benchmarksHref = asRoute(localizePath("/benchmarks", locale));
  const repoHref = item.repoUrl ?? item.websiteUrl;

  return (
    <section
      aria-label={t.ariaLabel}
      className={cn(
        "relative mt-7 border border-ink p-inset-surface",
        hasDetailPage && "group transition-colors duration-150 hover:bg-surface-hover",
      )}
    >
      <CropMarks />
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="tool-logo-trigger flex min-w-0 items-start gap-rel-cluster">
          <ToolLogo slug={item.slug} name={item.name} size="lg" eager />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-rel-group gap-y-rel-atomic">
              <h2 className="font-display text-[22px] leading-7 tracking-[-0.02em] text-ink">
                {hasDetailPage ? (
                  <Link
                    href={detailHref}
                    className="rounded-none text-ink transition-colors duration-150 group-hover:text-seal group-hover:underline focus-visible:outline-offset-4 after:absolute after:inset-0 after:content-['']"
                  >
                    {item.name}
                  </Link>
                ) : (
                  item.name
                )}
              </h2>
              <Tag tone="solid">{t.badge}</Tag>
              <span className="font-mono text-xs leading-5 tracking-[0.06em] text-seal">
                {t.openSourcePrefix} · {shortLicense(item.license)}
              </span>
            </div>

            <p className="mt-rel-tight max-w-[60ch] text-[15px] leading-relaxed text-ink-2 text-pretty">
              {item.tagline}
            </p>

            <ul className="mt-rel-group flex flex-wrap items-center gap-x-rel-cluster gap-y-rel-atomic font-mono text-xs leading-5 text-ink-3">
              <li>{platformSummary(item.platforms, 3, locale)}</li>
              {t.pillars.map((pillar) => (
                <li key={pillar} className="inline-flex items-center gap-rel-atomic">
                  <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-seal-pale" aria-hidden />
                  <span>{pillar}</span>
                </li>
              ))}
              {item.stars !== null && (
                <li className="inline-flex items-center gap-rel-atomic text-ink-2 tabular-nums">
                  <Star className="h-3.5 w-3.5 text-seal" strokeWidth={1.5} aria-hidden />
                  <span>{item.stars.toLocaleString("en-US")}</span>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-rel-group lg:shrink-0">
          <ButtonLink href={benchmarksHref} variant="solid" size="sm">
            {t.benchmarksCta}
          </ButtonLink>
          <ButtonAnchor href={repoHref} variant="ghost" size="sm" locale={locale}>
            GitHub
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
          </ButtonAnchor>
        </div>
      </div>
    </section>
  );
}
