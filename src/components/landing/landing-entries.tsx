import { ArrowDown, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getLandingEntries, type LandingEntry } from "@/modules/landing/data";

function EntryDiagram({ href }: Pick<LandingEntry, "href">) {
  switch (href) {
    case "/directory":
      return [20, 12, 4].map((y) => (
        <g key={y} transform={`translate(0 ${y})`}>
          <path d="M6 13 32 0 58 13 32 26Z" fill="var(--paper)" />
          <path d="M19 6.5 45 19.5M32 0v26M45 6.5 19 19.5" strokeDasharray="2 2" />
        </g>
      ));
    case "/benchmarks":
      return [11, 18, 27].map((height, index) => (
        <g key={height} transform={`translate(${7 + index * 16} ${32 - index * 3})`}>
          <path d={`M0 9l9 5 9 -5v-${height}l-9 -5 -9 5Z`} fill="var(--paper)" />
          <path d={`M0 ${9 - height}l9 5 9 -5M9 14v-${height}`} />
        </g>
      ));
    case "#inferyard":
      return (
        <>
          <path d="M32 11v10L13 31M32 21l19 10M13 36l19 10 19-10" strokeDasharray="3 2" />
          {[
            [32, 4],
            [13, 25],
            [51, 25],
          ].map(([x, y]) => (
            <path
              key={x}
              transform={`translate(${x} ${y})`}
              d="M0 0 10 5v10L0 20l-10-5V5ZM-10 5 0 10l10-5M0 10v10"
              fill="var(--paper)"
            />
          ))}
        </>
      );
    case "/feed":
      return Array.from({ length: 6 }, (_, i) => (
        <path
          key={i}
          transform={`translate(0 ${i * 4})`}
          d="M2 20C13 20 14 10 21 10s10 14 17 14S45 3 52 3s7 6 12 6"
        />
      ));
  }
}

export function LandingEntries({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const entries = getLandingEntries(locale);
  const t = getLandingMessages(locale);

  return (
    <nav className="v-entries v-container" aria-label={t.entriesAria}>
      <ul className="v-entries__list">
        {entries.map((item) => (
          <li key={item.href}>
            <Link href={asRoute(localizePath(item.href, locale))} className="v-entries__link">
              <svg className="v-diagram" viewBox="0 0 66 48" fill="none" stroke="currentColor" aria-hidden>
                <EntryDiagram href={item.href} />
              </svg>
              {item.href === "#inferyard" ? (
                <ArrowDown className="v-entries__arrow" aria-hidden />
              ) : (
                <ArrowUpRight className="v-entries__arrow" aria-hidden />
              )}
              <span className="v-entries__name">{item.title}</span>
              <span className="v-entries__detail">{item.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
