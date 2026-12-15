import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";

import { FeedRow } from "@/components/site/feed-row";
import { StaticSearchView } from "@/components/site/static-search-view";
import { ToolRow } from "@/components/site/tool-row";
import { ListRow } from "@/components/ui/list-row";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListSkeleton } from "@/components/ui/skeleton";
import { formatFullDate } from "@/lib/format";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { SITE_URL } from "@/lib/site";
import { IS_STATIC_EXPORT } from "@/lib/static-export";
import { formatIssueNumber } from "@/modules/blog/parse";
import { buildHref, parseSearchFilters, totalPages } from "@/modules/content/filters";
import { PAGE_SIZE, searchAll } from "@/modules/content/queries";

export function buildSearchMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  return {
    metadataBase: new URL(SITE_URL),
    title: getContentMessages(locale).search.metaTitle,
    robots: { index: false, follow: true },
  };
}

function Suggestions({ title, locale }: { title: string; locale: Locale }) {
  const suggestions = getContentMessages(locale).search.suggestions;
  const searchPath = localizePath("/search", locale);

  return (
    <div className="border-b border-rule py-8">
      <p className="font-display text-xl leading-snug">{title}</p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {suggestions.map((term) => (
          <li key={term}>
            <Link
              href={asRoute(buildHref(searchPath, { q: term }))}
              className="inline-flex items-center rounded-none border border-rule-strong px-3 py-1 text-sm leading-6 text-ink hover:border-ink hover:bg-seal-tint"
            >
              {term}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function SearchBody({
  searchParams,
  locale,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale: Locale;
}) {
  const t = getContentMessages(locale).search;
  const searchPath = localizePath("/search", locale);
  const directoryPath = localizePath("/directory", locale);
  const { q, page } = parseSearchFilters(await searchParams);
  const result = q ? await searchAll({ q, page }, locale) : null;
  const nothingFound =
    result !== null &&
    result.tools.length === 0 &&
    result.posts.length === 0 &&
    result.items.length === 0;
  const pages = totalPages(result?.itemTotal ?? 0, PAGE_SIZE.searchItems);

  return (
    <>
      <SearchForm action={searchPath} defaultValue={q} className="mt-6 max-w-xl" locale={locale} />

      {result === null ? (
        <div className="mt-6">
          <Suggestions title={t.initialPromptTitle} locale={locale} />
        </div>
      ) : nothingFound ? (
        <div className="mt-6">
          <div className="border-b border-rule py-8">
            <p className="font-display text-xl leading-snug">{t.notFoundTitle(q)}</p>
            <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-2">{t.notFoundHint}</p>
          </div>
          <Suggestions title={t.tryAnotherTitle} locale={locale} />
        </div>
      ) : (
        <div className="mt-8 space-y-12">
          {result.tools.length > 0 && (
            <section>
              <SectionHeading
                title={t.toolsSection}
                note={t.toolsCount(result.tools.length)}
                actions={
                  <Link href={asRoute(buildHref(directoryPath, { q }))} className="text-seal hover:underline">
                    {t.filterInDirectory}
                  </Link>
                }
              />
              <ul className="border-t border-rule">
                {result.tools.map((tool) => (
                  <ToolRow key={tool.slug} tool={tool} locale={locale} />
                ))}
              </ul>
            </section>
          )}

          {result.posts.length > 0 && (
            <section>
              <SectionHeading title={t.blogSection} note={t.blogCount(result.posts.length)} />
              <ul className="border-t border-rule">
                {result.posts.map((post) => (
                  <ListRow
                    key={post.slug}
                    href={localizePath(`/blog/${post.slug}`, locale)}
                    title={post.title}
                    wrap
                    leading={
                      <span className="shrink-0 font-mono text-xs leading-6 tracking-[0.08em] text-seal">
                        {formatIssueNumber(post.issueNumber)}
                      </span>
                    }
                    folio={`${formatFullDate(post.publishedAt, locale)} · ${t.readingTime(post.readingMinutes)}`}
                  >
                    {post.summary}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}

          {result.items.length > 0 && (
            <section>
              <SectionHeading title={t.feedSection} note={t.feedCountNote(result.itemTotal)} />
              <ul className="border-t border-rule">
                {result.items.map((item) => (
                  <FeedRow key={item.id} item={item} showSummary locale={locale} />
                ))}
              </ul>
              <Pagination
                page={page}
                totalPages={pages}
                hrefFor={(next) => buildHref(searchPath, { q, page: next > 1 ? next : undefined })}
                locale={locale}
              />
            </section>
          )}
        </div>
      )}
    </>
  );
}

export function SearchPageView({
  searchParams,
  locale = DEFAULT_LOCALE,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale?: Locale;
}) {
  const t = getContentMessages(locale).search;

  return (
    <div className="page-container py-10 lg:py-14">
      <SectionHeading as="h1" title={t.headingTitle} note={t.headingNote} />
      <Suspense fallback={<ListSkeleton rows={6} className="mt-8" />}>
        {IS_STATIC_EXPORT ? (
          <StaticSearchView locale={locale} />
        ) : (
          <SearchBody searchParams={searchParams} locale={locale} />
        )}
      </Suspense>
    </div>
  );
}
