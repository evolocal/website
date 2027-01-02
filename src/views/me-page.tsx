import type { Metadata } from "next";

import { MeWorkspace } from "@/components/site/me-workspace";
import { SectionHeading } from "@/components/ui/section-heading";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

export function buildMeMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getCommunityMessages(locale).mePage;

  return {
    title: t.metaTitle,
    description: t.metaDescription,
    robots: { index: false, follow: false },
  };
}

export async function MePageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getCommunityMessages(locale).mePage;
  const strictCatalog = process.env.STRICT_OFFICIAL_CATALOG === "1";
  const { artifactMeta, sha256: officialCatalogSha256 } = await fetchOfficialCatalogData({
    strict: strictCatalog,
  });

  return (
    <section className="page-container py-inset-page-y">
      <SectionHeading as="h1" compact title={t.heading} className="mb-rel-section" />
      <MeWorkspace
        artifactMeta={artifactMeta}
        officialCatalogSha256={officialCatalogSha256}
        locale={locale}
      />
    </section>
  );
}
