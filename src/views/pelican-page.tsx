import type { Metadata } from "next";
import Link from "next/link";

import { PelicanGallery } from "@/components/site/pelican-gallery";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

export function buildPelicanMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getBenchmarksMessages(locale).pelicanPage;
  const site = getSiteMeta(locale);
  const path = localizePath("/benchmarks/pelican", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/benchmarks/pelican", locale, SITE_URL),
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

export async function PelicanPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getBenchmarksMessages(locale).pelicanPage;
  const strictCatalog =
    process.env.STATIC_EXPORT === "1" && process.env.STRICT_OFFICIAL_CATALOG === "1";
  const { artifactMeta, sha256: officialCatalogSha256 } = await fetchOfficialCatalogData({
    strict: strictCatalog,
  });

  return (
    <section className="page-container py-10 lg:py-14">
      <header className="mb-8 flex flex-col gap-3 border-b border-rule-strong pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-normal leading-[1.2] tracking-[-0.02em] text-ink sm:text-[36px] text-balance">
            {t.heading}
          </h1>
          <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-ink-2 text-pretty">
            {t.introBeforePrompt}
            <span className="font-mono text-[13px] text-ink">{t.promptText}</span>
            {t.introAfterPrompt}
          </p>
        </div>
        <Link
          href={asRoute(localizePath("/benchmarks", locale))}
          className="shrink-0 font-mono text-xs text-ink-3 hover:text-seal"
        >
          {t.backToBenchmarks}
        </Link>
      </header>
      <PelicanGallery
        artifactMeta={artifactMeta}
        officialCatalogSha256={officialCatalogSha256}
        locale={locale}
      />
    </section>
  );
}

export default PelicanPageView;
