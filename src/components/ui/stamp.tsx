"use client";

import { useId } from "react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";

export function stampLabel(date: Date | null, locale: Locale = "en"): string {
  return date
    ? `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, "0")}`
    : getCommonMessages(locale).stamp.unlabeled;
}

export function VerifyStamp({
  date,
  className,
  locale: explicitLocale,
}: {
  date: Date | null;
  className?: string;
  locale?: Locale;
}) {
  const ringId = useId();
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).stamp;
  const label = stampLabel(date, locale);

  return (
    <svg
      viewBox="0 0 132 132"
      width={132}
      height={132}
      role="img"
      aria-label={date ? t.ariaWithDate(label) : t.ariaUnlabeled}
      className={cn("stamp -rotate-12", className)}
    >
      <circle cx="66" cy="66" r="65.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="66" cy="66" r="37" fill="none" stroke="currentColor" strokeWidth="1" />
      <g className="stamp-ring">
        <path id={ringId} d="M66,18a48,48 0 1,1 -0.01,0" fill="none" />
        <text fill="currentColor" fontFamily="var(--font-mono)" fontSize="9" letterSpacing="3.2">
          <textPath href={`#${ringId}`}>{t.ringText}</textPath>
        </text>
      </g>
      <text
        x="66"
        y="61"
        textAnchor="middle"
        fill="currentColor"
        fontFamily={locale === "zh" ? "var(--font-sans)" : "var(--font-mono)"}
        fontSize={locale === "zh" ? "17" : "12"}
        fontWeight="600"
        letterSpacing={locale === "zh" ? undefined : "1.2"}
      >
        {t.centerText}
      </text>
      <text
        x="66"
        y="83"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="var(--font-mono)"
        fontSize="12"
        letterSpacing="1"
      >
        {label}
      </text>
    </svg>
  );
}
