import { ArrowDown, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getLandingEntries } from "@/modules/landing/data";

export function LandingEntries({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const entries = getLandingEntries(locale);
  const t = getLandingMessages(locale);

  return (
    <nav className="v-entries v-container" aria-label={t.entriesAria}>
      <ul className="v-entries__list">
        {entries.map((item) => (
          <li key={item.href}>
            <Link href={asRoute(localizePath(item.href, locale))} className="v-entries__link">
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
