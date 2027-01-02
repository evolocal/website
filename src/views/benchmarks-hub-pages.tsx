import { BenchmarksCompareView } from "@/components/site/benchmarks-compare-view";
import { BenchmarksHardwareView } from "@/components/site/benchmarks-hardware-view";
import { BenchmarksModelView } from "@/components/site/benchmarks-model-view";
import { BenchmarksSubmissionsView } from "@/components/site/benchmarks-submissions-view";
import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
import { JsonLd } from "@/components/ui/json-ld";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, SITE_URL } from "@/lib/site";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

async function loadCatalog() {
  const strictCatalog = process.env.STRICT_OFFICIAL_CATALOG === "1";
  return fetchOfficialCatalogData({ strict: strictCatalog });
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
