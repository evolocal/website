"use client";

import { useId } from "react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";

export function AboutSeal({
  className,
  locale: explicitLocale,
}: {
  className?: string;
  locale?: Locale;
}) {
  const ringId = useId();
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).aboutSeal;

  return (
    <svg
      viewBox="0 0 180 180"
      width={180}
      height={180}
      role="img"
      aria-label={t.ariaLabel}
      className={className}
    >
      <circle
        cx="90"
        cy="90"
        r="88.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        pathLength={100}
        className="ab-seal__outer"
      />
      <circle
        cx="90"
        cy="90"
        r="56"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.85"
        strokeDasharray="2 3"
        className="ab-seal__inner"
      />
      <g className="ab-seal__ticks">
        <line x1="90" y1="38" x2="90" y2="50" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
        <line x1="90" y1="130" x2="90" y2="142" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
        <line x1="38" y1="90" x2="50" y2="90" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
        <line x1="130" y1="90" x2="142" y2="90" stroke="currentColor" strokeWidth="0.9" pathLength={100} />
      </g>

      <g className="ab-seal__ring">
        <path id={ringId} d="M90,19a71,71 0 1,1 -0.01,0" fill="none" />
        <text
          fill="currentColor"
          fontFamily={locale === "zh" ? "var(--font-sans)" : "var(--font-mono)"}
          fontSize="9.2"
          letterSpacing={locale === "zh" ? "4.2" : "3.4"}
        >
          <textPath href={`#${ringId}`}>{t.ringText}</textPath>
        </text>
      </g>

      <text
        x="90"
        y="86"
        textAnchor="middle"
        fill="currentColor"
        fontFamily={locale === "zh" ? "var(--font-sans)" : "var(--font-mono)"}
        fontSize={locale === "zh" ? "20" : "13"}
        fontWeight="600"
        letterSpacing={locale === "zh" ? "2" : "2.2"}
      >
        {t.centerText}
      </text>
      <text
        x="90"
        y="107"
        textAnchor="middle"
        fill="currentColor"
        fontFamily={locale === "zh" ? "var(--font-sans)" : "var(--font-mono)"}
        fontSize="10.5"
        letterSpacing="1.6"
      >
        {t.establishedText}
      </text>
    </svg>
  );
}
