"use client";

import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";

export function ErrorContent({
  message,
  onRetry,
  locale: explicitLocale,
}: {
  message?: string;
  onRetry: () => void;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).error;

  return (
    <div className="py-24">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="font-display text-[32px] leading-[1.2] tracking-[-0.02em] sm:text-[44px]">
          {t.title}
        </h1>
        <span className="font-mono text-xs leading-5 tracking-[0.16em] text-ink-3">{t.badge}</span>
      </div>
      <p className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-ink-2">
        {message ?? t.defaultSiteMessage} {t.hintSuffix}
      </p>
      <Button variant="solid" onClick={onRetry} className="mt-8">
        {t.retry}
      </Button>
    </div>
  );
}
