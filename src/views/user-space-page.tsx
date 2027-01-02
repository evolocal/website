import { UserSpaceView } from "@/components/site/user-space-view";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export function UserSpacePageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  return (
    <section className="page-container py-10 lg:py-14">
      <UserSpaceView locale={locale} />
    </section>
  );
}
