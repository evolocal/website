"use client";

import { useEffect } from "react";

import { ErrorContent } from "@/components/site/error-content";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { createLogger, serializeError, type Logger } from "@/lib/logger";

const loggers = new Map<string, Logger>();

function getBoundaryLogger(boundary: string): Logger {
  let logger = loggers.get(boundary);
  if (!logger) {
    logger = createLogger("ui:error-boundary", { boundary });
    loggers.set(boundary, logger);
  }
  return logger;
}

export function SiteErrorBoundary({
  error,
  reset,
  boundary,
  locale,
  withChrome = false,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  boundary: string;
  locale?: Locale;
  withChrome?: boolean;
}) {
  const contextLocale = useLocale();
  const resolvedLocale = locale ?? contextLocale;
  const message = getCommonMessages(resolvedLocale).error.defaultServerMessage;

  useEffect(() => {
    getBoundaryLogger(boundary).error("error_boundary_triggered", {
      locale: resolvedLocale,
      digest: error.digest ?? null,
      error: serializeError(error),
    });
  }, [boundary, error, resolvedLocale]);

  if (withChrome) {
    return (
      <div className="flex min-h-screen flex-col">
        <SiteHeader locale={resolvedLocale} />
        <main className="page-container flex-1">
          <ErrorContent message={message} onRetry={reset} locale={resolvedLocale} />
        </main>
        <SiteFooter locale={resolvedLocale} />
      </div>
    );
  }

  return (
    <div className="page-container">
      <ErrorContent message={message} onRetry={reset} locale={resolvedLocale} />
    </div>
  );
}
