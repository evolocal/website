import { Suspense } from "react";
import type { Metadata } from "next";

import { StaticSearchView } from "@/components/site/static-search-view";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListSkeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { SITE_URL } from "@/lib/site";

export function buildSearchMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  return {
    metadataBase: new URL(SITE_URL),
    title: getContentMessages(locale).search.metaTitle,
    robots: { index: false, follow: true },
  };
}

export function SearchPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getContentMessages(locale).search;

  return (
    <div className="page-container py-10 lg:py-14">
      <SectionHeading as="h1" title={t.headingTitle} note={t.headingNote} />
      <Suspense fallback={<ListSkeleton rows={6} className="mt-8" />}>
        <StaticSearchView locale={locale} />
      </Suspense>
    </div>
  );
}
