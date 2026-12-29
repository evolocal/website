import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";

import { FeedRow } from "@/components/site/feed-row";
import { SearchEmptyState, SearchScopeStrip, SearchStage } from "@/components/site/search-layout";
import { StaticSearchView } from "@/components/site/static-search-view";
import { ToolRow } from "@/components/site/tool-row";
import { ListRow } from "@/components/ui/list-row";
import { LiveSearchForm } from "@/components/ui/live-search-form";
import { Pagination } from "@/components/ui/pagination";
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
  const blogPath = localizePath("/blog", locale);
  const { q, page } = parseSearchFilters(await searchParams);
  const result = q ? await searchAll({ q, page }, locale) : null;
  const toolTotal = result ? (result.toolTotal ?? result.tools.length) : 0;
  const postTotal = result ? (result.postTotal ?? result.posts.length) : 0;
  const itemTotal = result?.itemTotal ?? 0;
  const resolvedPage = result?.page ?? page;
  const nothingFound = result !== null && toolTotal === 0 && postTotal === 0 && itemTotal === 0;
  const pages = totalPages(itemTotal, PAGE_SIZE.searchItems);
  const hitCounts =
    result && !nothingFound
      ? { tools: toolTotal, posts: postTotal, items: itemTotal }
      : null;

  return (
    <>
      <SearchStage locale={locale} counts={hitCounts}>
        <LiveSearchForm
          action={searchPath}
          defaultValue={q}
          size="lg"
          className="w-full"
          locale={locale}
        />
      </SearchStage>

      {result === null ? (
        <SearchScopeStrip locale={locale} />
      ) : nothingFound ? (
        <SearchEmptyState query={q} locale={locale} />
      ) : (
        <div className="mt-rel-section space-y-12">
          {result.tools.length > 0 && (
            <section id="search-tools" className="scroll-mt-24">
              <SectionHeading
                title={t.toolsSection}
                note={t.toolsCount(toolTotal)}
                actions={
                  <Link href={asRoute(buildHref(directoryPath, { q }))} className="text-seal hover:underline">
                    {t.filterInDirectory}
                  </Link>
                }
              />
              <ul>
                {result.tools.map((tool) => (
                  <ToolRow key={tool.slug} tool={tool} locale={locale} />
                ))}
              </ul>
            </section>
          )}

          {result.posts.length > 0 && (
            <section id="search-blog" className="scroll-mt-24">
              <SectionHeading
                title={t.blogSection}
                note={t.blogCount(postTotal)}
                actions={
                  postTotal > result.posts.length ? (
                    <Link href={asRoute(blogPath)} className="text-seal hover:underline">
                      {t.viewAllInBlog}
                    </Link>
                  ) : undefined
                }
              />
              <ul>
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

          {itemTotal > 0 && (
            <section id="search-feed" className="scroll-mt-24">
              <SectionHeading title={t.feedSection} note={t.feedCountNote(itemTotal)} />
              <ul>
                {result.items.map((item) => (
                  <FeedRow key={item.id} item={item} showSummary locale={locale} />
                ))}
              </ul>
              <Pagination
                page={resolvedPage}
                totalPages={pages}
                total={itemTotal}
                pageSize={PAGE_SIZE.searchItems}
                hrefFor={(next) =>
                  `${buildHref(searchPath, { q, page: next > 1 ? next : undefined })}#search-feed`
                }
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
