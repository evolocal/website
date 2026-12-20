import type { Metadata } from "next";

import { FeedbackFormView } from "@/components/site/feedback-form-view";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";

export function buildFeedbackMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getCommunityFeedbackMessages(locale).page;
  const site = getSiteMeta(locale);
  const path = localizePath("/feedback", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/feedback", locale),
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

export function FeedbackPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getCommunityFeedbackMessages(locale).page;

  return (
    <section className="page-container py-10 lg:py-14">
      <header className="mb-8 border-b border-rule-strong pb-5">
        <h1 className="text-2xl font-normal tracking-[-0.02em] text-ink lg:text-3xl">
          {t.heading}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2">{t.subtitle}</p>
      </header>
      <FeedbackFormView locale={locale} />
    </section>
  );
}
