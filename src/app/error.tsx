"use client";

import { useEffect } from "react";

import { ErrorContent } from "@/components/site/error-content";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { createLogger, serializeError } from "@/lib/logger";

const logger = createLogger("ui:error-boundary", { boundary: "root" });

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale = useLocale();
  const message = getCommonMessages(locale).error.defaultServerMessage;

  useEffect(() => {
    logger.error("error_boundary_triggered", {
      locale,
      digest: error.digest ?? null,
      error: serializeError(error),
    });
  }, [error, locale]);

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
