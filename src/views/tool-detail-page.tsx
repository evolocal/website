import Link from "next/link";
import { ArrowRight, ArrowUpRight, Star } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";

import { COMMUNITY_SPOTLIGHT_SLUG } from "@/components/site/community-tool-spotlight";
import { FeedRow } from "@/components/site/feed-row";
import { ToolLogo } from "@/components/site/tool-logo";
import { ToolRow } from "@/components/site/tool-row";
import { ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { FactGrid, type FactItemData } from "@/components/ui/fact-grid";
import { JsonLd } from "@/components/ui/json-ld";
import { SectionHeading } from "@/components/ui/section-heading";
import { ArticleSkeleton } from "@/components/ui/skeleton";
import { VerifyStamp } from "@/components/ui/stamp";
import { Tag } from "@/components/ui/tag";
import { formatFullDate } from "@/lib/format";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { atRequestTime } from "@/lib/request-time";
import { asRoute } from "@/lib/routes";
import { shareCardImages, SITE_URL } from "@/lib/site";
import {
  getHardwareHint,
  getHardwareLabel,
  getPricingLabel,
  PLATFORM_LABELS,
  toolCategory,
} from "@/modules/content/contracts";
import { buildHref } from "@/modules/content/filters";
import { getRelatedTools, getTool, getToolFeed } from "@/modules/content/queries";
import { getToolLogo } from "@/modules/content/tool-logos";
import { localizeToolDetail } from "@/modules/i18n/catalog";

export async function buildToolDetailMetadata(
  params: Promise<{ slug: string }>,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Metadata> {
  const { slug } = await params;
  const t = getContentMessages(locale).toolDetail;
  const raw = await getTool(slug);
  if (!raw) return { title: t.notFoundTitle, robots: { index: false } };
  const tool = localizeToolDetail(raw, locale);

  const canonical = localizePath(`/tools/${slug}`, locale);
  const titleSep = locale === "zh" ? "：" : ": ";
  return {
    metadataBase: new URL(SITE_URL),
    title: `${tool.name}${titleSep}${tool.tagline}`,
    description: tool.summary.slice(0, 150),
    alternates: buildLocaleAlternates(`/tools/${slug}`, locale),
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      url: canonical,
      title: `${tool.name} · ${tool.tagline}`,
      description: tool.summary.slice(0, 150),
    },
  };
}

function formatResourceHost(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (!cleanPath || cleanPath === "/") return host;
    const compactPath = cleanPath.length > 28 ? `${cleanPath.slice(0, 27)}…` : cleanPath;
    return `${host}${compactPath}`;
  } catch {
    return url;
  }
}

async function ToolBody({
  params,
  locale,
}: {
  params: Promise<{ slug: string }>;
  locale: Locale;
}) {
  const { slug } = await params;
  await atRequestTime();
  const rawTool = await getTool(slug);
  if (!rawTool) notFound();

  const tool = localizeToolDetail(rawTool, locale);
  const [related, feed] = await Promise.all([getRelatedTools(rawTool), getToolFeed(rawTool)]);
  const category = toolCategory(tool.category, locale);
  const t = getContentMessages(locale);
  const d = t.toolDetail;
  const directoryPath = localizePath("/directory", locale);
  const canonical = localizePath(`/tools/${slug}`, locale);
  const benchmarksPath = localizePath("/benchmarks", locale);
  const platformJoiner = locale === "zh" ? "、" : ", ";
  const resourcesTitle = locale === "zh" ? "相关入口" : "Resources";

  const factItems: FactItemData[] = [
    {
      key: "license",
      label: d.creditLicense,
      value: tool.license,
      mono: true,
    },
    {
      key: "platforms",
      label: d.creditPlatforms,
      value: tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join(platformJoiner),
      mono: true,
    },
    {
      key: "open-source",
      label: d.creditOpenSource,
      value: tool.isOpenSource ? t.common.yes : t.common.no,
      mono: true,
    },
    {
      key: "pricing",
      label: d.factPricing,
      value: getPricingLabel(tool.pricing, locale),
      mono: true,
    },
    {
      key: "hardware",
      label: d.creditHardware,
      value: getHardwareLabel(tool.hardware, locale),
      hint: getHardwareHint(tool.hardware, locale),
      mono: true,
    },
    ...(tool.stars !== null
      ? [
          {
            key: "stars",
            label: d.factStars,
            value: (
              <span className="inline-flex items-center gap-rel-atomic">
                <Star className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
                {tool.stars.toLocaleString("en-US")}
              </span>
            ),
            hint: tool.starsFetchedAt
              ? d.starsFetchedAt(formatFullDate(tool.starsFetchedAt, locale))
              : undefined,
            mono: true,
          },
        ]
      : []),
    {
      key: "verified",
      label: d.factVerifiedAt,
      value: tool.verifiedAt ? formatFullDate(tool.verifiedAt, locale) : t.common.unlabeled,
      mono: true,
    },
  ];

  const externalResources = [
    { key: "website", label: d.visitWebsite, href: tool.websiteUrl },
    ...(tool.repoUrl ? [{ key: "repo", label: d.sourceRepo, href: tool.repoUrl }] : []),
    ...(tool.docsUrl ? [{ key: "docs", label: d.docs, href: tool.docsUrl }] : []),
  ];

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: tool.name,
          description: tool.summary,
          url: `${SITE_URL}${canonical}`,
          operatingSystem: tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join(", "),
          ...(tool.pricing === "open" || tool.pricing === "free"
            ? { offers: { "@type": "Offer", price: "0", priceCurrency: locale === "zh" ? "CNY" : "USD" } }
            : {}),
        }}
      />

      <nav aria-label={d.breadcrumbAria}>
        <ol className="flex flex-wrap items-center gap-rel-atomic text-[13px] leading-5 text-ink-3">
          <li>
            <Link href={asRoute(directoryPath)} className="hover:text-ink">
              {t.directory.headingTitle}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link
              href={asRoute(buildHref(directoryPath, { category: tool.category }))}
              className="hover:text-ink"
            >
              {category.label}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="text-ink">
            {tool.name}
          </li>
        </ol>
      </nav>

      <header className="relative mt-rel-section pe-24 sm:pe-40">
        <VerifyStamp
          date={tool.verifiedAt}
          locale={locale}
          className="pointer-events-none absolute end-0 -top-2 h-20 w-20 sm:h-[120px] sm:w-[120px]"
        />
        {getToolLogo(tool.slug) ? (
          <div className="tool-logo-trigger flex flex-wrap items-center gap-rel-cluster">
            <ToolLogo slug={tool.slug} name={tool.name} size="lg" eager />
            <div className="flex flex-wrap items-baseline gap-rel-group">
              <h1 className="font-display text-[36px] leading-[1.1] tracking-[-0.02em] text-balance sm:text-[44px]">
                {tool.name}
              </h1>
              {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
                <Tag>{d.communityBadge}</Tag>
              )}
            </div>
          </div>
        ) : (
          <h1 className="font-display text-[36px] leading-[1.1] tracking-[-0.02em] text-balance sm:text-[44px]">
            {tool.name}
          </h1>
        )}
        <p className="mt-rel-group max-w-[46ch] text-[17px] leading-relaxed text-ink-2">{tool.tagline}</p>
        <div className="mt-7 flex flex-wrap items-center gap-rel-group">
          <ButtonAnchor href={tool.websiteUrl} variant="solid" locale={locale}>
            {d.visitWebsite}
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </ButtonAnchor>
          {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
            <ButtonLink href={asRoute(benchmarksPath)} variant="outline">
              {d.benchmarksCta}
            </ButtonLink>
          )}
          {tool.repoUrl && (
            <ButtonAnchor href={tool.repoUrl} variant="ghost" locale={locale}>
              {d.sourceRepo}
            </ButtonAnchor>
          )}
          {tool.docsUrl && (
            <ButtonAnchor href={tool.docsUrl} variant="ghost" locale={locale}>
              {d.docs}
            </ButtonAnchor>
          )}
        </div>
      </header>

      <section aria-label={d.keyFacts} className="mt-rel-chapter">
        <FactGrid columns={3} items={factItems} />
      </section>

      <div className="mt-rel-band grid items-start gap-rel-band lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-rel-chapter">
          <section>
            <SectionHeading title={d.whatItIs} />
            <p className="mt-rel-tight max-w-[64ch] text-[16px] leading-[1.85] text-pretty">{tool.summary}</p>
          </section>

          <section>
            <SectionHeading title={d.highlights} />
            <ul className="mt-rel-tight list-disc space-y-rel-tight ps-5 marker:text-ink-3">
              {tool.highlights.map((highlight) => (
                <li key={highlight} className="max-w-[62ch] text-[15px] leading-[1.8] text-pretty">
                  {highlight}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <SectionHeading title={d.bestFor} />
            <p className="mt-rel-tight max-w-[60ch] text-[15px] leading-relaxed text-pretty text-ink-2">
              {tool.bestFor}
            </p>
          </section>
        </div>

        <aside className="space-y-rel-chapter">
          {tool.hardwareNote && (
            <section>
              <SectionHeading title={d.hardwareRequirements} />
              <p className="mt-rel-tight text-sm leading-relaxed text-pretty text-ink-2">
                {tool.hardwareNote}
              </p>
            </section>
          )}

          <section>
            <SectionHeading title={resourcesTitle} />
            <ul>
              {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
                <li>
                  <Link
                    href={asRoute(benchmarksPath)}
                    className="group flex items-baseline justify-between gap-rel-group py-inset-row-compact-y text-sm text-ink no-underline transition-colors hover:text-seal"
                  >
                    <span className="font-medium group-hover:underline">{d.benchmarksCta}</span>
                    <span className="inline-flex min-w-0 items-center gap-rel-atomic text-[13px] text-ink-3 group-hover:text-seal">
                      <span className="truncate">{benchmarksPath}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
                    </span>
                  </Link>
                </li>
              )}
              {externalResources.map((resource) => (
                <li key={resource.key}>
                  <a
                    href={resource.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-baseline justify-between gap-rel-group py-inset-row-compact-y text-sm text-ink no-underline transition-colors hover:text-seal"
                  >
                    <span className="shrink-0 font-medium group-hover:underline">
                      {resource.label}
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-rel-atomic text-[13px] text-ink-3 group-hover:text-seal">
                      <span className="truncate">{formatResourceHost(resource.href)}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
                    </span>
                    <span className="sr-only">{t.common.opensInNewTabSr}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-16">
          <SectionHeading title={d.relatedTools} note={category.label} />
          <ul className="grid grid-cols-1 gap-x-10 sm:grid-cols-2 sm:[&>li:nth-last-child(2):nth-child(odd)]:border-b-0">
            {related.map((item) => (
              <ToolRow key={item.slug} tool={item} compact locale={locale} />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-16">
        <SectionHeading title={d.relatedFeed} note={d.latestFirst} />
        {feed.length === 0 ? (
          <p className="mt-4 text-sm leading-relaxed text-ink-3">{d.noRelatedFeed}</p>
        ) : (
          <ul>
            {feed.map((item) => (
              <FeedRow key={item.id} item={item} showSummary locale={locale} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export function ToolDetailPageView({
  params,
  locale = DEFAULT_LOCALE,
}: {
  params: Promise<{ slug: string }>;
  locale?: Locale;
}) {
  return (
    <article className="page-container py-10 lg:py-14">
      <Suspense fallback={<ArticleSkeleton />}>
        <ToolBody params={params} locale={locale} />
      </Suspense>
    </article>
  );
}
