"use client";

import { ErrorContent } from "@/components/site/error-content";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";

export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = useLocale();
  const message = getCommonMessages(locale).error.defaultServerMessage;

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader locale={locale} />
      <main className="page-container flex-1">
        <ErrorContent message={message} onRetry={reset} locale={locale} />
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
