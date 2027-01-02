import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

import { CropMarks } from "@/components/ui/crop-marks";
import type { Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { buildHref } from "@/modules/content/filters";

export interface SearchHitCounts {
  tools: number;
  benchmarks?: number;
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
  const benchmarkCount = counts?.benchmarks ?? 0;
  const totalHits = counts ? counts.tools + benchmarkCount + counts.posts + counts.items : 0;
  const showSummary = counts !== undefined && counts !== null && totalHits > 0;

  return (
    <div className="relative mt-rel-block border border-rule-strong p-inset-plate">
      <CropMarks />
      {children}

      {showSummary ? (
        <div className="mt-rel-cluster flex flex-wrap items-center justify-between gap-x-rel-block gap-y-rel-tight border-t border-rule pt-rel-group">
          <span
            aria-live="polite"
            className="font-mono text-xs leading-5 tracking-[0.06em] text-ink-2 tabular-nums"
          >
            {t.resultsSummary(totalHits)}
          </span>
          <nav aria-label={t.headingTitle} className="flex flex-wrap items-center gap-rel-tight">
            {counts.tools > 0 && (
              <a
                href="#search-tools"
                className="inline-flex min-h-11 items-center gap-rel-atomic border border-rule-strong px-inset-micro-x py-inset-micro-y font-mono text-xs leading-5 text-ink transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal sm:min-h-7"
              >
                <span>{t.toolsSection}</span>
                <span className="text-ink-3 tabular-nums">{counts.tools}</span>
              </a>
            )}
            {benchmarkCount > 0 && (
              <a
                href="#search-benchmarks"
                className="inline-flex min-h-11 items-center gap-rel-atomic border border-rule-strong px-inset-micro-x py-inset-micro-y font-mono text-xs leading-5 text-ink transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal sm:min-h-7"
              >
                <span>{t.benchmarksSection}</span>
                <span className="text-ink-3 tabular-nums">{benchmarkCount}</span>
              </a>
            )}
            {counts.posts > 0 && (
              <a
                href="#search-blog"
                className="inline-flex min-h-11 items-center gap-rel-atomic border border-rule-strong px-inset-micro-x py-inset-micro-y font-mono text-xs leading-5 text-ink transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal sm:min-h-7"
              >
                <span>{t.blogSection}</span>
                <span className="text-ink-3 tabular-nums">{counts.posts}</span>
              </a>
            )}
            {counts.items > 0 && (
              <a
                href="#search-feed"
                className="inline-flex min-h-11 items-center gap-rel-atomic border border-rule-strong px-inset-micro-x py-inset-micro-y font-mono text-xs leading-5 text-ink transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal sm:min-h-7"
              >
                <span>{t.feedSection}</span>
                <span className="text-ink-3 tabular-nums">{counts.items}</span>
              </a>
            )}
          </nav>
        </div>
      ) : (
        <div className="mt-rel-cluster flex flex-wrap items-center gap-x-rel-group gap-y-rel-tight">
          <span className="font-mono text-xs leading-5 tracking-[0.08em] text-ink-3">
            {t.tryLabel}
          </span>
          <ul className="flex flex-wrap gap-rel-tight">
            {t.suggestions.map((term) => (
              <li key={term}>
                <Link
                  href={asRoute(buildHref(searchPath, { q: term }))}
                  className="inline-flex min-h-11 items-center rounded-none border border-rule-strong px-inset-control-compact-x py-inset-control-compact-y text-[13px] leading-5 text-ink transition-colors hover:border-ink hover:bg-seal-tint sm:min-h-8"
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

function scopeCellClass(index: number): string {
  const base = "group flex flex-col justify-between gap-rel-cluster py-rel-block transition-colors";
  if (index === 0) {
    return `${base} sm:pr-rel-block lg:pr-rel-block`;
  }
  if (index === 1) {
    return `${base} border-t border-rule sm:border-t-0 sm:border-l sm:pl-rel-block lg:px-rel-block`;
  }
  if (index === 2) {
    return `${base} border-t border-rule sm:border-l-0 sm:pr-rel-block lg:border-t-0 lg:border-l lg:px-rel-block`;
  }
  return `${base} border-t border-rule sm:border-l sm:pl-rel-block lg:border-t-0 lg:pl-rel-block lg:pr-0`;
}

export function SearchScopeStrip({ locale }: { locale: Locale }) {
  const t = getContentMessages(locale).search;

  return (
    <div className="mt-rel-section grid grid-cols-1 border-y border-rule-strong sm:grid-cols-2 lg:grid-cols-4">
      {t.scopes.map((scope, index) => (
        <Link
          key={scope.href}
          href={asRoute(localizePath(scope.href, locale))}
          className={scopeCellClass(index)}
        >
          <div>
            <div className="flex items-baseline gap-rel-tight">
              <span className="font-mono text-xs leading-5 tracking-[0.14em] text-ink-3 tabular-nums">
                {scope.index}
              </span>
              <h2 className="font-display text-lg leading-6 tracking-[-0.01em] text-ink transition-colors group-hover:text-seal">
                {scope.title}
              </h2>
            </div>
            <p className="mt-rel-tight text-sm leading-relaxed text-pretty text-ink-2">
              {scope.description}
            </p>
          </div>
          <span className="inline-flex items-center gap-rel-atomic font-mono text-xs leading-5 tracking-[0.06em] text-seal group-hover:underline">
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
  const trimmed = query.trim();
  const benchmarksHref = buildHref(
    localizePath("/benchmarks/models", locale),
    trimmed ? { q: trimmed } : {},
  );
  const directoryHref = localizePath("/directory", locale);

  return (
    <div className="mt-rel-section border-b border-rule pb-rel-section">
      <p className="font-display text-xl leading-snug">{t.notFoundTitle(query)}</p>
      <p className="mt-rel-tight max-w-[52ch] text-sm leading-relaxed text-pretty text-ink-2">
        {t.notFoundHint}
      </p>
      <div className="mt-rel-block flex flex-wrap items-center gap-rel-group">
        <Link
          href={asRoute(benchmarksHref)}
          className="inline-flex min-h-11 items-center gap-rel-tight border border-ink bg-ink px-inset-control-x py-inset-control-y font-mono text-xs leading-4 text-paper no-underline transition-colors hover:bg-seal hover:border-seal sm:min-h-8"
        >
          <span>{t.searchInBenchmarks(trimmed || query)}</span>
          <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
        </Link>
        <Link
          href={asRoute(directoryHref)}
          className="inline-flex min-h-11 items-center gap-rel-tight border border-rule-strong bg-paper px-inset-control-x py-inset-control-y font-mono text-xs leading-4 text-ink no-underline transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal sm:min-h-8"
        >
          <span>{t.browseDirectory}</span>
          <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
