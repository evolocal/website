import { ChevronLeft, ChevronRight } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";
import { pagination } from "@/modules/content/filters";

const linkClass =
  "inline-flex h-9 min-w-9 items-center justify-center px-inset-micro-x font-mono text-[13px] leading-5 text-ink-2 transition-colors hover:text-seal";

const arrowClass =
  "inline-flex h-11 w-11 items-center justify-center rounded-none border border-rule-strong text-ink transition-colors hover:border-ink";

interface PaginationProps {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
  locale?: Locale;
}

export function Pagination({ page, totalPages, hrefFor, locale = DEFAULT_LOCALE }: PaginationProps) {
  const entries = pagination(page, totalPages);
  if (entries.length === 0) return null;
  const t = getCommonMessages(locale).pagination;

  return (
    <nav aria-label={t.navAria} className="mt-rel-block flex items-center gap-rel-tight">
      {page > 1 ? (
        <a href={hrefFor(page - 1)} className={arrowClass} rel="prev">
          <ChevronLeft className="h-5 w-5" strokeWidth={1.5} aria-hidden />
          <span className="sr-only">{t.prev}</span>
        </a>
      ) : (
        <span className={cn(arrowClass, "opacity-40")} aria-hidden>
          <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
        </span>
      )}

      <span className="mx-2 h-5 w-px bg-rule-strong" aria-hidden />

      {entries.map((entry, index) =>
        entry === "gap" ? (
          <span key={`gap-${index}`} className="px-1 font-mono text-[13px] text-ink-3" aria-hidden>
            …
          </span>
        ) : entry === page ? (
          <span
            key={entry}
            aria-current="page"
            className="inline-flex h-9 min-w-9 items-center justify-center bg-ink px-inset-micro-x font-mono text-[13px] text-paper"
          >
            {entry}
          </span>
        ) : (
          <a key={entry} href={hrefFor(entry)} className={linkClass}>
            {entry}
          </a>
        ),
      )}

      <span className="mx-2 h-5 w-px bg-rule-strong" aria-hidden />

      {page < totalPages ? (
        <a href={hrefFor(page + 1)} className={arrowClass} rel="next">
          <ChevronRight className="h-5 w-5" strokeWidth={1.5} aria-hidden />
          <span className="sr-only">{t.next}</span>
        </a>
      ) : (
        <span className={cn(arrowClass, "opacity-40")} aria-hidden>
          <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
        </span>
      )}
    </nav>
  );
}
