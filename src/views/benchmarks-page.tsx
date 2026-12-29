import type { Metadata } from "next";

import { BenchmarksOverviewView } from "@/components/site/benchmarks-overview";
import { JsonLd } from "@/components/ui/json-ld";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

export function buildBenchmarksMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getBenchmarksMessages(locale).page;
  const site = getSiteMeta(locale);
  const path = localizePath("/benchmarks", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/benchmarks", locale, SITE_URL),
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

export async function BenchmarksPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const messages = getBenchmarksMessages(locale);
  const t = messages.page;
  const strictCatalog =
    process.env.STATIC_EXPORT === "1" && process.env.STRICT_OFFICIAL_CATALOG === "1";
  const {
    benchmarks: officialBenchmarks,
    artifactMeta,
    sha256: officialCatalogSha256,
    securityPolicy,
  } = await fetchOfficialCatalogData({ strict: strictCatalog });
  const site = getSiteMeta(locale);
  const pageUrl = `${SITE_URL}${localizePath("/benchmarks", locale)}`;
  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `${t.metaTitle} · ${site.name}`,
    description: t.metaDescription,
    url: pageUrl,
    inLanguage: locale === "zh" ? "zh-CN" : "en",
    creator: {
      "@type": "Organization",
      name: site.name,
      url: SITE_URL,
    },
    distribution: [
      {
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: `${SITE_URL}/data/benchmarks.json`,
      },
    ],
  };

  return (
    <>
      <JsonLd data={datasetLd} />
      <BenchmarksOverviewView
        officialBenchmarks={officialBenchmarks}
        artifactMeta={artifactMeta}
        officialCatalogSha256={officialCatalogSha256}
        securityPolicy={securityPolicy}
        locale={locale}
      />
    </>
  );
}

export default BenchmarksPageView;
