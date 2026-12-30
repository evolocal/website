import { Rss } from "lucide-react";
import { Suspense } from "react";
import type { Metadata } from "next";

import { StaticFeedView } from "@/components/site/static-feed-view";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListSkeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { parseFeedFilters } from "@/modules/content/filters";
import { getFeedFacets, listFeedItems } from "@/modules/content/queries";
import type { StaticFeedRecord } from "@/modules/static/types";

export function buildFeedMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getContentMessages(locale).feed;
  const site = getSiteMeta(locale);
  const path = localizePath("/feed", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription(site.name),
    alternates: {
      ...buildLocaleAlternates("/feed", locale),
      types: {
        "application/rss+xml": `${SITE_URL}${localizePath("/feed.xml", locale)}`,
      },
    },
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${path}`,
      title: `${t.metaTitle} · ${site.name}`,
      description: t.metaDescription(site.name),
    },
  };
}

async function StaticFeedBody({ locale }: { locale: Locale }) {
  const defaultFilters = parseFeedFilters({});
  const [{ items, total, snapshotBefore }, facets] = await Promise.all([
    listFeedItems(defaultFilters),
    getFeedFacets(),
  ]);
  const initialItems: StaticFeedRecord[] = items.map((item) => ({
    ...item,
    publishedAt: item.publishedAt?.toISOString() ?? null,
    searchTitle: "",
    searchBody: "",
  }));

  return (
    <StaticFeedView
      initialItems={initialItems}
      initialTotal={total}
      initialSnapshotBefore={snapshotBefore}
      initialFacets={facets}
      locale={locale}
    />
  );
}

export function FeedPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getContentMessages(locale).feed;

  return (
    <div className="page-container py-10 lg:py-14">
      <SectionHeading
        as="h1"
        title={t.headingTitle}
        note={t.headingNote}
        actions={
          <a
            href={localizePath("/feed.xml", locale)}
            className="inline-flex items-center gap-1 text-seal hover:underline"
          >
            <Rss className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
            RSS
          </a>
        }
      />
      <Suspense fallback={<ListSkeleton rows={12} className="mt-8" />}>
        <StaticFeedBody locale={locale} />
      </Suspense>
    </div>
  );
}
