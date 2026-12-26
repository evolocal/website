import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { InferYardGuide } from "@/components/site/benchmarks-inferyard";
import { BenchmarksView } from "@/components/site/benchmarks-view";
import { ButtonLink } from "@/components/ui/button";
import { JsonLd } from "@/components/ui/json-ld";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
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
    <section className="page-container pt-4 pb-10 sm:pt-8 lg:pt-10 lg:pb-14">
      <JsonLd data={datasetLd} />
      <header className="@container mb-3 grid gap-2 sm:mb-5 sm:gap-4 lg:grid-cols-2 lg:gap-0">
        <div className="self-start lg:border-e lg:border-rule-strong lg:py-4 lg:pe-8">
          <h1 className="text-[28px] leading-[1.2] font-normal tracking-[-0.02em] text-balance text-ink sm:text-[36px]">
            {t.heading}
          </h1>
          <p className="mt-1 max-w-[60ch] text-sm leading-5 text-pretty text-ink-2 sm:mt-2 sm:leading-relaxed">
            {t.subtitle}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-rel-cluster gap-y-rel-tight">
            <ButtonLink
              href={asRoute(localizePath("/me", locale))}
              variant="outline"
              size="sm"
              className="gap-rel-atomic border-rule-strong text-xs tracking-normal text-ink normal-case hover:border-ink"
            >
              <span>{messages.toolbar.manageSubmissions}</span>
              <ArrowUpRight aria-hidden="true" size={14} strokeWidth={1.5} />
            </ButtonLink>
            <Link
              href={asRoute(localizePath("/benchmarks/pelican", locale))}
              className="inline-flex h-8 shrink-0 items-center font-mono text-xs text-ink-3 no-underline transition-colors duration-150 hover:text-seal hover:underline"
            >
              {t.pelicanLink}
            </Link>
          </div>
        </div>
        <InferYardGuide locale={locale} />
      </header>
      <BenchmarksView
        officialBenchmarks={officialBenchmarks}
        artifactMeta={artifactMeta}
        officialCatalogSha256={officialCatalogSha256}
        securityPolicy={securityPolicy}
        locale={locale}
      />
    </section>
  );
}

export default BenchmarksPageView;
