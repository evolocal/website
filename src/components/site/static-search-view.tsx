"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FeedRow } from "@/components/site/feed-row";
import { ToolRow } from "@/components/site/tool-row";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/list-row";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { formatIssueNumber } from "@/modules/blog/parse";
import { buildHref, parseSearchFilters, totalPages } from "@/modules/content/filters";
import {
  interceptSamePathClick,
  loadStaticBlog,
  loadStaticFeed,
  loadStaticTools,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { STATIC_PAGE_SIZE, searchStaticSite } from "@/modules/static/client-query";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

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

interface SearchBundle {
  locale: Locale;
  tools: StaticToolRecord[];
  posts: StaticBlogRecord[];
  feed: StaticFeedRecord[];
}

export function StaticSearchView({ locale: explicitLocale }: { locale?: Locale }) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const searchPath = localizePath("/search", locale);
  const directoryPath = localizePath("/directory", locale);
  const router = useRouter();
  const [queryString, setQueryString] = useState("");
  const [bundle, setBundle] = useState<SearchBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const handleQueryChange = useCallback((next: string) => {
    setQueryString(next);
  }, []);

  const { q, page } = useMemo(
    () => parseSearchFilters(searchParamsToRecord(new URLSearchParams(queryString))),
    [queryString],
  );

  const activeBundle = bundle?.locale === locale ? bundle : null;

  useEffect(() => {
    if (!q || activeBundle) return;
    let active = true;
    Promise.all([loadStaticTools(), loadStaticBlog(locale), loadStaticFeed()])
      .then(([toolsData, blogData, feedData]) => {
        if (active) {
          setBundle({
            locale,
            tools: toolsData.tools,
            posts: blogData.posts,
            feed: feedData.items,
          });
          setLoadError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : t.search.loadFailedFallback);
      });
    return () => {
      active = false;
    };
  }, [q, activeBundle, retryTick, locale, t.search.loadFailedFallback]);

  const result = useMemo(() => {
    if (!q || !activeBundle) return null;
    return searchStaticSite(activeBundle, { q, page }, STATIC_PAGE_SIZE.searchItems);
  }, [q, page, activeBundle]);

  const nothingFound =
    result !== null &&
    result.tools.length === 0 &&
    result.posts.length === 0 &&
    result.items.length === 0;
  const pages = totalPages(result?.itemTotal ?? 0, STATIC_PAGE_SIZE.searchItems);
  const activeLoadError = Boolean(q) && !activeBundle ? loadError : null;
  const isLoading = Boolean(q) && !activeBundle && !activeLoadError;

  const retryLoad = () => {
    setLoadError(null);
    setRetryTick((tick) => tick + 1);
  };

  const navigate = (href: string) => {
    router.push(asRoute(href), { scroll: false });
  };

  return (
    <div onClick={(event) => interceptSamePathClick(event, searchPath, navigate)}>
      <SearchParamsSync onChange={handleQueryChange} />
      <SearchForm
        action={searchPath}
        defaultValue={q}
        className="mt-6 max-w-xl"
        locale={locale}
        onSubmitQuery={(query) => navigate(buildHref(searchPath, { q: query || undefined }))}
      />

      {activeLoadError ? (
        <div className="mt-6 border-b border-rule py-8">
          <p className="text-sm text-red">{activeLoadError}</p>
          <Button size="sm" onClick={retryLoad} className="mt-3">
            {t.common.retryLoadIndex}
          </Button>
        </div>
      ) : isLoading ? (
        <p className="mt-6 border-b border-rule py-8 text-sm text-ink-3">{t.search.loadingIndex}</p>
      ) : result === null ? (
        <div className="mt-6">
          <Suggestions title={t.search.initialPromptTitle} locale={locale} />
        </div>
      ) : nothingFound ? (
        <div className="mt-6">
          <div className="border-b border-rule py-8">
            <p className="font-display text-xl leading-snug">{t.search.notFoundTitle(q)}</p>
            <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-2">{t.search.notFoundHint}</p>
          </div>
          <Suggestions title={t.search.tryAnotherTitle} locale={locale} />
        </div>
      ) : (
        <div className="mt-8 space-y-12">
          {result.tools.length > 0 && (
            <section>
              <SectionHeading
                title={t.search.toolsSection}
                note={t.search.toolsCount(result.tools.length)}
                actions={
                  <Link href={asRoute(buildHref(directoryPath, { q }))} className="text-seal hover:underline">
                    {t.search.filterInDirectory}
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
              <SectionHeading title={t.search.blogSection} note={t.search.blogCount(result.posts.length)} />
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
                    folio={`${formatFullDate(post.publishedAt, locale)} · ${t.search.readingTime(post.readingMinutes)}`}
                  >
                    {post.summary}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}

          {result.items.length > 0 && (
            <section>
              <SectionHeading title={t.search.feedSection} note={t.search.feedCountNote(result.itemTotal)} />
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
    </div>
  );
}
