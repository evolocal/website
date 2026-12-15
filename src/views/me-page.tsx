import type { Metadata } from "next";

import { MeWorkspace } from "@/components/site/me-workspace";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";

export function buildMeMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getCommunityMessages(locale).mePage;

  return {
    title: t.metaTitle,
    description: t.metaDescription,
    robots: { index: false, follow: false },
  };
}

export function MePageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getCommunityMessages(locale).mePage;

  return (
    <section className="page-container py-10 lg:py-14">
      <header className="mb-8 border-b border-rule-strong pb-5">
        <h1 className="text-2xl font-normal tracking-[-0.02em] text-ink lg:text-3xl">
          {t.heading}
        </h1>
      </header>
      <MeWorkspace locale={locale} />
    </section>
  );
}
