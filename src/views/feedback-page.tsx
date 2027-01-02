import { FeedbackFormView } from "@/components/site/feedback-form-view";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";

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
