import { UserSpaceView } from "@/components/site/user-space-view";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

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
