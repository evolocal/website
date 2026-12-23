import Link from "next/link";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";

export function NotFoundContent({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getCommonMessages(locale).notFound;
  const entries = [
    { href: localizePath("/", locale), label: t.home },
    { href: localizePath("/directory", locale), label: t.directory },
    { href: localizePath("/benchmarks", locale), label: t.benchmarks },
    { href: localizePath("/search", locale), label: t.search },
  ] as const;

  return (
    <div className="py-24">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="font-display text-[32px] leading-[1.2] tracking-[-0.02em] sm:text-[44px]">
          {t.title}
        </h1>
        <span className="font-mono text-xs leading-5 tracking-[0.16em] text-ink-3">404</span>
      </div>
      <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-ink-2">{t.description}</p>
      <ul className="mt-rel-section flex flex-wrap gap-rel-group">
        {entries.map((item) => (
          <li key={item.href}>
            <Link
              href={asRoute(item.href)}
              className="inline-flex items-center border border-rule-strong px-inset-control-compact-x py-inset-control-y text-sm leading-6 text-ink transition-colors hover:border-ink hover:bg-surface-hover"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
