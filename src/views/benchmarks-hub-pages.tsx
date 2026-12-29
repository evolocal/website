import type { Metadata } from "next";

import { BenchmarksCompareView } from "@/components/site/benchmarks-compare-view";
import { BenchmarksHardwareView } from "@/components/site/benchmarks-hardware-view";
import { BenchmarksModelView } from "@/components/site/benchmarks-model-view";
import { BenchmarksSubmissionsView } from "@/components/site/benchmarks-submissions-view";
import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
import { JsonLd } from "@/components/ui/json-ld";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

function buildMeta(params: {
  path: string;
  title: string;
  description: string;
  locale: Locale;
}): Metadata {
  const site = getSiteMeta(params.locale);
  const localized = localizePath(params.path, params.locale);
  return {
    metadataBase: new URL(SITE_URL),
    title: params.title,
    description: params.description,
    alternates: buildLocaleAlternates(params.path, params.locale, SITE_URL),
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(params.locale),
      siteName: site.name,
      url: `${SITE_URL}${localized}`,
      title: `${params.title} · ${site.name}`,
      description: params.description,
    },
  };
}

async function loadCatalog() {
  const strictCatalog =
    process.env.STATIC_EXPORT === "1" && process.env.STRICT_OFFICIAL_CATALOG === "1";
  return fetchOfficialCatalogData({ strict: strictCatalog });
}

export function buildTrackMetadata(
  track: ScoredTrackSlug,
  locale: Locale = DEFAULT_LOCALE,
): Metadata {
  const copy = getBenchmarksHubMessages(locale).tracks[track];
  return buildMeta({
    path: `/benchmarks/${track}`,
    title: copy.title,
    description: copy.tagline,
    locale,
  });
}

export async function BenchmarksTrackPageView({
  track,
  locale = DEFAULT_LOCALE,
}: {
  track: ScoredTrackSlug;
  locale?: Locale;
}) {
  const copy = getBenchmarksHubMessages(locale).tracks[track];
  const site = getSiteMeta(locale);
  const { benchmarks, artifactMeta, sha256, securityPolicy } = await loadCatalog();
  const pageUrl = `${SITE_URL}${localizePath(`/benchmarks/${track}`, locale)}`;
  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `${copy.title} · ${site.name}`,
    description: copy.tagline,
    url: pageUrl,
    inLanguage: locale === "zh" ? "zh-CN" : "en",
  };
  return (
    <>
      <JsonLd data={datasetLd} />
      <BenchmarksTrackWorkspace
        track={track}
        officialBenchmarks={benchmarks}
        artifactMeta={artifactMeta}
        officialCatalogSha256={sha256}
        securityPolicy={securityPolicy}
        locale={locale}
      />
    </>
  );
}

export function buildHardwareMatrixMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getBenchmarksHubMessages(locale).hardwarePage;
  return buildMeta({
    path: "/benchmarks/hardware",
    title: t.metaTitle,
    description: t.metaDescription,
    locale,
  });
}

export async function BenchmarksHardwarePageView({
  locale = DEFAULT_LOCALE,
}: {
  locale?: Locale;
} = {}) {
  const { benchmarks, artifactMeta, sha256, securityPolicy } = await loadCatalog();
  return (
    <BenchmarksHardwareView
      officialBenchmarks={benchmarks}
      artifactMeta={artifactMeta}
      officialCatalogSha256={sha256}
      securityPolicy={securityPolicy}
      locale={locale}
    />
  );
}

export function buildModelProfileMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getBenchmarksHubMessages(locale).modelPage;
  return buildMeta({
    path: "/benchmarks/models",
    title: t.metaTitle,
    description: t.metaDescription,
    locale,
  });
}

export async function BenchmarksModelPageView({
  locale = DEFAULT_LOCALE,
}: {
  locale?: Locale;
} = {}) {
  const { benchmarks, artifactMeta, sha256, securityPolicy } = await loadCatalog();
  return (
    <BenchmarksModelView
      officialBenchmarks={benchmarks}
      artifactMeta={artifactMeta}
      officialCatalogSha256={sha256}
      securityPolicy={securityPolicy}
      locale={locale}
    />
  );
}

export function buildCompareMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getBenchmarksHubMessages(locale).compare;
  return buildMeta({
    path: "/benchmarks/compare",
    title: t.metaTitle,
    description: t.metaDescription,
    locale,
  });
}

export async function BenchmarksComparePageView({
  locale = DEFAULT_LOCALE,
}: {
  locale?: Locale;
} = {}) {
  const { benchmarks, artifactMeta, sha256, securityPolicy } = await loadCatalog();
  return (
    <BenchmarksCompareView
      officialBenchmarks={benchmarks}
      artifactMeta={artifactMeta}
      officialCatalogSha256={sha256}
      securityPolicy={securityPolicy}
      locale={locale}
    />
  );
}

export function buildSubmissionsMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getBenchmarksHubMessages(locale).submissionsPage;
  return buildMeta({
    path: "/benchmarks/submissions",
    title: t.metaTitle,
    description: t.metaDescription,
    locale,
  });
}

export async function BenchmarksSubmissionsPageView({
  locale = DEFAULT_LOCALE,
}: {
  locale?: Locale;
} = {}) {
  const { benchmarks, artifactMeta, sha256, securityPolicy } = await loadCatalog();
  return (
    <BenchmarksSubmissionsView
      officialBenchmarks={benchmarks}
      artifactMeta={artifactMeta}
      officialCatalogSha256={sha256}
      securityPolicy={securityPolicy}
      locale={locale}
    />
  );
}
