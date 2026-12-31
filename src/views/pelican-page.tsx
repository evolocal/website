import type { Metadata } from "next";

import { BenchmarksShell } from "@/components/site/benchmarks-shell";
import { PelicanGallery } from "@/components/site/pelican-gallery";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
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
  const pelicanTrack = getBenchmarksHubMessages(locale).tracks.pelican;
  const strictCatalog = process.env.STRICT_OFFICIAL_CATALOG === "1";
  const { artifactMeta, sha256: officialCatalogSha256 } = await fetchOfficialCatalogData({
    strict: strictCatalog,
  });

  return (
    <BenchmarksShell active="pelican" locale={locale}>
      <div className="mb-6 border-b border-rule-strong pb-4">
        <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink">{t.heading}</h2>
        <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-pretty text-ink-2">
          {t.introBeforePrompt}
          <span className="font-mono text-[13px] text-ink">{t.promptText}</span>
          {t.introAfterPrompt}
        </p>
        <p
          data-track-workload="pelican"
          className="mt-2 max-w-[68ch] font-mono text-xs text-ink-3"
        >
          {pelicanTrack.predictsWorkload}
        </p>
      </div>
      <PelicanGallery
        artifactMeta={artifactMeta}
        officialCatalogSha256={officialCatalogSha256}
        locale={locale}
      />
    </BenchmarksShell>
  );
}

export default PelicanPageView;
