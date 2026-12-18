import type { Metadata } from "next";

import { LandingEntries } from "@/components/landing/landing-entries";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingInferYard } from "@/components/landing/landing-inferyard";
import { HardwareComparison } from "@/components/landing/landing-sections";
import { LandingPartners } from "@/components/site/partner-communities";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { JsonLd } from "@/components/ui/json-ld";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";

export function buildHomeMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const site = getSiteMeta(locale);
  const t = getLandingMessages(locale);
  const pageTitle = `${site.name} · ${t.metaTitle}`;
  const path = localizePath("/", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      absolute: pageTitle,
    },
    description: site.description,
    alternates: buildLocaleAlternates("/", locale),
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${path}`,
      title: pageTitle,
      description: site.description,
    },
  };
}

export function HomePageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const site = getSiteMeta(locale);
  const t = getLandingMessages(locale);
  const homeUrl = `${SITE_URL}${localizePath("/", locale)}`;
  const searchTarget = `${SITE_URL}${localizePath("/search", locale)}?q={search_term_string}`;

  const siteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: site.name,
    url: homeUrl,
    potentialAction: {
      "@type": "SearchAction",
      target: searchTarget,
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <>
      <JsonLd data={siteLd} />
      <a className="v-skip" href="#landing-main">
        {t.skipToMain}
      </a>
      <SiteHeader locale={locale} />

      <main id="landing-main">
        <LandingHero locale={locale} />
        <LandingEntries locale={locale} />
        <LandingInferYard locale={locale} />
        <HardwareComparison locale={locale} />
        <LandingPartners locale={locale} />
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
