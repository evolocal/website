import { Suspense } from "react";
import type { Metadata } from "next";

import {
  COMMUNITY_SPOTLIGHT_SLUG,
  CommunityToolSpotlight,
} from "@/components/site/community-tool-spotlight";
import { StaticDirectoryView } from "@/components/site/static-directory-view";
import { JsonLd } from "@/components/ui/json-ld";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListSkeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { parseToolFilters } from "@/modules/content/filters";
import { getTool, getToolFacets, listTools } from "@/modules/content/queries";
import type { StaticToolRecord } from "@/modules/static/types";

export function buildDirectoryMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getContentMessages(locale).directory;
  const site = getSiteMeta(locale);
  const path = localizePath("/directory", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/directory", locale),
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${path}`,
      title: `${t.metaTitle} · ${site.name}`,
      description: t.metaDescription,
    },
  };
}

async function StaticDirectoryBody({ locale }: { locale: Locale }) {
  const defaultFilters = parseToolFilters({});
  const [{ items, total }, facets, spotlightTool] = await Promise.all([
    listTools(defaultFilters),
    getToolFacets(),
    getTool(COMMUNITY_SPOTLIGHT_SLUG),
  ]);
  const initialItems: StaticToolRecord[] = items.map((tool) => ({
    ...tool,
    verifiedAt: tool.verifiedAt?.toISOString() ?? null,
    searchTitle: "",
    searchBody: "",
  }));

  return (
    <>
      <CommunityToolSpotlight tool={spotlightTool} locale={locale} />
      <StaticDirectoryView
        initialItems={initialItems}
        initialTotal={total}
        initialFacets={facets}
        locale={locale}
      />
    </>
  );
}

export function DirectoryPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getContentMessages(locale).directory;
  const site = getSiteMeta(locale);
  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${t.metaTitle} · ${site.name}`,
    description: t.metaDescription,
    url: `${SITE_URL}${localizePath("/directory", locale)}`,
    inLanguage: locale === "zh" ? "zh-CN" : "en",
    isPartOf: {
      "@type": "WebSite",
      name: site.name,
      url: SITE_URL,
    },
  };

  return (
    <div className="page-container py-10 lg:py-14">
      <JsonLd data={collectionLd} />
      <SectionHeading as="h1" title={t.headingTitle} note={t.headingNote} />
      <Suspense fallback={<ListSkeleton rows={12} className="mt-8" />}>
        <StaticDirectoryBody locale={locale} />
      </Suspense>
    </div>
  );
}
