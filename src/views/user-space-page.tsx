import type { Metadata } from "next";

import { UserSpaceView } from "@/components/site/user-space-view";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

export function buildUserSpaceMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getCommunityMessages(locale).userSpacePage;
  const site = getSiteMeta(locale);
  const path = localizePath("/u", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/u", locale),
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

export async function UserSpacePageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const strictCatalog = process.env.STRICT_OFFICIAL_CATALOG === "1";
  const { artifactMeta, sha256: officialCatalogSha256 } = await fetchOfficialCatalogData({
    strict: strictCatalog,
  });

  return (
    <section className="page-container py-10 lg:py-14">
      <UserSpaceView
        artifactMeta={artifactMeta}
        officialCatalogSha256={officialCatalogSha256}
        locale={locale}
      />
    </section>
  );
}
