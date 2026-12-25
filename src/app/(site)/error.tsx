"use client";

import { useEffect } from "react";

import { ErrorContent } from "@/components/site/error-content";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { createLogger, serializeError } from "@/lib/logger";

const logger = createLogger("ui:error-boundary", { boundary: "site" });

export default function SiteError({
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
    <div className="page-container">
      <ErrorContent message={message} onRetry={reset} locale={locale} />
    </div>
  );
}
