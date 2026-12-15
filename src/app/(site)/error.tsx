"use client";

import { ErrorContent } from "@/components/site/error-content";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";

export default function SiteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = useLocale();
  const message = getCommonMessages(locale).error.defaultServerMessage;

  return (
    <div className="page-container">
      <ErrorContent message={message} onRetry={reset} locale={locale} />
    </div>
  );
}
