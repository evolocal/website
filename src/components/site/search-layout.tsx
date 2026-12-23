import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { buildHref } from "@/modules/content/filters";

export interface SearchHitCounts {
  tools: number;
  posts: number;
  items: number;
}

export function SearchStage({
  locale,
  counts,
  children,
}: {
  locale: Locale;
  counts?: SearchHitCounts | null;
  children?: ReactNode;
}) {
  const t = getContentMessages(locale).search;
  const searchPath = localizePath("/search", locale);
  const totalHits = counts ? counts.tools + counts.posts + counts.items : 0;
  const showSummary = counts !== undefined && counts !== null && totalHits > 0;

  return (
    <div className="mt-rel-block">
      {children}

      {showSummary ? (
        <div className="mt-rel-cluster flex flex-wrap items-center justify-between gap-x-rel-block gap-y-rel-tight">
          <span className="text-[13px] leading-5 text-ink-2 tabular-nums">
            {t.resultsSummary(totalHits)}
          </span>
          <nav aria-label={t.headingTitle} className="flex flex-wrap items-center gap-x-rel-block gap-y-rel-tight">
            {counts.tools > 0 && (
              <a
                href="#search-tools"
                className="inline-flex items-center gap-rel-atomic py-inset-micro-y text-[13px] leading-5 text-ink transition-colors hover:text-seal hover:underline"
              >
                <span>{t.toolsSection}</span>
                <span className="text-ink-3 tabular-nums">{counts.tools}</span>
              </a>
            )}
            {counts.posts > 0 && (
              <a
                href="#search-blog"
                className="inline-flex items-center gap-rel-atomic py-inset-micro-y text-[13px] leading-5 text-ink transition-colors hover:text-seal hover:underline"
              >
                <span>{t.blogSection}</span>
                <span className="text-ink-3 tabular-nums">{counts.posts}</span>
              </a>
            )}
            {counts.items > 0 && (
              <a
                href="#search-feed"
                className="inline-flex items-center gap-rel-atomic py-inset-micro-y text-[13px] leading-5 text-ink transition-colors hover:text-seal hover:underline"
              >
                <span>{t.feedSection}</span>
                <span className="text-ink-3 tabular-nums">{counts.items}</span>
              </a>
            )}
          </nav>
        </div>
      ) : (
        <div className="mt-rel-cluster flex flex-wrap items-center gap-x-rel-group gap-y-rel-tight">
          <span className="text-[13px] leading-5 text-ink-3">
            {t.tryLabel}
          </span>
          <ul className="flex flex-wrap gap-rel-tight">
            {t.suggestions.map((term) => (
              <li key={term}>
                <Link
                  href={asRoute(buildHref(searchPath, { q: term }))}
                  className="inline-flex items-center rounded-none border border-rule-strong px-inset-control-compact-x py-inset-control-compact-y text-[13px] leading-5 text-ink transition-colors hover:border-ink hover:bg-surface-hover"
                >
                  {term}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function SearchScopeStrip({ locale }: { locale: Locale }) {
  const t = getContentMessages(locale).search;

  return (
    <div className="mt-rel-chapter grid grid-cols-1 gap-rel-section sm:grid-cols-3">
      {t.scopes.map((scope) => (
        <Link
          key={scope.href}
          href={asRoute(localizePath(scope.href, locale))}
          className="group flex flex-col justify-between gap-rel-group"
        >
          <div>
            <h2 className="font-display text-lg leading-6 font-medium tracking-[-0.01em] text-ink transition-colors group-hover:text-seal">
              {scope.title}
            </h2>
            <p className="mt-rel-tight text-sm leading-relaxed text-pretty text-ink-2">
              {scope.description}
            </p>
          </div>
          <span className="inline-flex items-center gap-rel-atomic text-sm leading-5 text-seal group-hover:underline">
            <span>{scope.cta}</span>
            <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
          </span>
        </Link>
      ))}
    </div>
  );
}

export function SearchEmptyState({ query, locale }: { query: string; locale: Locale }) {
  const t = getContentMessages(locale).search;

  return (
    <div className="mt-rel-section">
      <p className="font-display text-xl leading-snug">{t.notFoundTitle(query)}</p>
      <p className="mt-rel-tight max-w-[52ch] text-sm leading-relaxed text-pretty text-ink-2">
        {t.notFoundHint}
      </p>
    </div>
  );
}
