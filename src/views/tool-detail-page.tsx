import Link from "next/link";
import { ArrowUpRight, Star } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";

import { COMMUNITY_SPOTLIGHT_SLUG } from "@/components/site/community-tool-spotlight";
import { FeedRow } from "@/components/site/feed-row";
import { ToolLogo } from "@/components/site/tool-logo";
import { ToolRow } from "@/components/site/tool-row";
import { ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { CropMarks } from "@/components/ui/crop-marks";
import { JsonLd } from "@/components/ui/json-ld";
import { SectionHeading } from "@/components/ui/section-heading";
import { ArticleSkeleton } from "@/components/ui/skeleton";
import { VerifyStamp } from "@/components/ui/stamp";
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

function Credit({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-l border-rule px-inset-nested-sm py-inset-row-compact-y first:border-l-0">
      <dt className="text-xs leading-[15px] tracking-[0.08em] text-ink-3">{label}</dt>
      <dd className="mt-rel-atomic text-xs leading-[15px] text-ink">{children}</dd>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="text-sm leading-6 text-pretty text-ink">{children}</td>
    </tr>
  );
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
  const platformJoiner = locale === "zh" ? "、" : ", ";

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
        <ol className="flex flex-wrap items-center gap-rel-atomic font-mono text-xs leading-5 text-ink-3">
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

      <header className="relative mt-9 border border-rule-strong px-inset-plate py-8 sm:py-10 lg:px-10 lg:py-12 lg:pr-40">
        <CropMarks />
        <VerifyStamp
          date={tool.verifiedAt}
          locale={locale}
          className="pointer-events-none absolute -top-9 -right-2 h-24 w-24 sm:-top-11 sm:-right-11 sm:h-[132px] sm:w-[132px]"
        />
        {getToolLogo(tool.slug) ? (
          <div className="tool-logo-trigger flex flex-wrap items-center gap-4">
            <ToolLogo slug={tool.slug} name={tool.name} size="lg" eager />
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[36px] leading-[1.1] tracking-[-0.02em] text-balance sm:text-[44px]">
                {tool.name}
              </h1>
              {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
                <span className="bg-ink px-inset-micro-x py-inset-micro-y font-mono text-xs leading-5 tracking-[0.08em] text-paper">
                  {d.communityBadge}
                </span>
              )}
            </div>
          </div>
        ) : (
          <h1 className="font-display text-[36px] leading-[1.1] tracking-[-0.02em] text-balance sm:text-[44px]">
            {tool.name}
          </h1>
        )}
        <p className="mt-3 max-w-[46ch] text-[17px] leading-relaxed text-ink-2">{tool.tagline}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <ButtonAnchor href={tool.websiteUrl} variant="solid">
            {d.visitWebsite}
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </ButtonAnchor>
          {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
            <ButtonLink href={asRoute(localizePath("/benchmarks", locale))}>
              {d.benchmarksCta}
            </ButtonLink>
          )}
          {tool.repoUrl && <ButtonAnchor href={tool.repoUrl}>{d.sourceRepo}</ButtonAnchor>}
          {tool.docsUrl && <ButtonAnchor href={tool.docsUrl}>{d.docs}</ButtonAnchor>}
        </div>
      </header>

      <dl className="grid grid-cols-2 border-y border-rule-strong sm:grid-cols-5">
        <Credit label={d.creditLicense}>{tool.license}</Credit>
        <Credit label={d.creditPlatforms}>
          {tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join(" / ")}
        </Credit>
        <Credit label={d.creditOpenSource}>{tool.isOpenSource ? t.common.yes : t.common.no}</Credit>
        <Credit label={d.creditPricing}>{getPricingLabel(tool.pricing, locale)}</Credit>
        <Credit label={d.creditHardware}>{getHardwareLabel(tool.hardware, locale)}</Credit>
      </dl>

      <div className="mt-12 grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
        <div className="min-w-0 space-y-12">
          <section>
            <SectionHeading title={d.whatItIs} />
            <p className="mt-5 max-w-[64ch] text-[16px] leading-[1.85]">{tool.summary}</p>
          </section>

          <section>
            <SectionHeading title={d.highlights} />
            <ul className="mt-5 space-y-3">
              {tool.highlights.map((highlight) => (
                <li key={highlight} className="flex gap-3">
                  <span className="mt-rel-tight h-[7px] w-[7px] shrink-0 rounded-full bg-seal-pale" aria-hidden />
                  <p className="max-w-[62ch] text-[15px] leading-[1.8]">{highlight}</p>
                </li>
              ))}
            </ul>
          </section>

          {tool.hardwareNote && (
            <section>
              <SectionHeading
                title={d.hardwareRequirements}
                note={getHardwareHint(tool.hardware, locale)}
              />
              <p className="mt-5 max-w-[64ch] text-[15px] leading-[1.85]">{tool.hardwareNote}</p>
            </section>
          )}

          <section className="border border-rule-strong px-6 py-6">
            <h2 className="font-display text-[22px] leading-7 tracking-[-0.02em]">{d.bestFor}</h2>
            <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-ink-2">{tool.bestFor}</p>
          </section>
        </div>

        <aside>
          <section>
            <SectionHeading title={d.keyFacts} />
            <table className="spec-table">
              <tbody>
                <Fact label={d.creditLicense}>{tool.license}</Fact>
                <Fact label={d.creditPlatforms}>
                  {tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join(platformJoiner)}
                </Fact>
                <Fact label={d.creditOpenSource}>{tool.isOpenSource ? t.common.yes : t.common.no}</Fact>
                <Fact label={d.factPricing}>{getPricingLabel(tool.pricing, locale)}</Fact>
                <Fact label={d.creditHardware}>
                  <span className="block">{getHardwareLabel(tool.hardware, locale)}</span>
                  <span className="mt-rel-atomic block text-xs leading-5 text-pretty text-ink-3">
                    {getHardwareHint(tool.hardware, locale)}
                  </span>
                </Fact>
                {tool.stars !== null && (
                  <Fact label={d.factStars}>
                    <span className="inline-flex items-center gap-rel-atomic">
                      <Star className="h-3.5 w-3.5 text-seal" strokeWidth={1.5} aria-hidden />
                      {tool.stars.toLocaleString("en-US")}
                    </span>
                    {tool.starsFetchedAt && (
                      <span className="mt-rel-atomic block text-xs leading-5 text-ink-3">
                        {d.starsFetchedAt(formatFullDate(tool.starsFetchedAt, locale))}
                      </span>
                    )}
                  </Fact>
                )}
                <Fact label={d.factVerifiedAt}>
                  {tool.verifiedAt ? formatFullDate(tool.verifiedAt, locale) : t.common.unlabeled}
                </Fact>
              </tbody>
            </table>
          </section>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-16">
          <SectionHeading title={d.relatedTools} note={category.label} />
          <ul className="grid grid-cols-1 gap-x-10 sm:grid-cols-2">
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
