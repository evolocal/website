"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FeedRow } from "@/components/site/feed-row";
import { SearchEmptyState, SearchScopeStrip, SearchStage } from "@/components/site/search-layout";
import { consumeSearchInputFocusRequest } from "@/components/site/search-shortcut";
import { ToolRow } from "@/components/site/tool-row";
import { ListRow } from "@/components/ui/list-row";
import { ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { scrollToListTop } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { matchBenchmarks } from "@/modules/agent-ready/search";
import type { AgentBenchmarkRecord } from "@/modules/agent-ready/types";
import { formatIssueNumber } from "@/modules/blog/format";
import { buildHref, parseSearchFilters, totalPages } from "@/modules/content/filters";
import {
  interceptSamePathClick,
  loadStaticBenchmarks,
  loadStaticBlog,
  loadStaticFeed,
  loadStaticTools,
  peekStaticBenchmarks,
  peekStaticBlog,
  peekStaticFeed,
  peekStaticTools,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { STATIC_PAGE_SIZE, searchStaticSite } from "@/modules/static/client-query";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

interface SourceSlice<T> {
  data: T | null;
  error: string | null;
}

interface BlogSlice {
  locale: Locale;
  data: StaticBlogRecord[] | null;
  error: string | null;
}

const BENCHMARK_SEARCH_LIMIT = 12;

function resolveBenchmarkTrackHref(suite: string, locale: Locale): string {
  const normalized = suite.trim().toLowerCase();
  if (normalized === "zh-core") return localizePath("/benchmarks/core", locale);
  if (normalized === "zh-vision") return localizePath("/benchmarks/vision", locale);
  if (normalized === "zh-os-ops") return localizePath("/benchmarks/os-ops", locale);
  if (normalized === "agent-interaction") return localizePath("/benchmarks/agent", locale);
  return localizePath("/benchmarks", locale);
}

function formatBenchmarkFolio(
  row: AgentBenchmarkRecord,
  formatPassRate: (pct: string) => string,
  formatSpeed: (tps: string) => string,
): string {
  const parts: string[] = [];
  if (row.passRate !== null) {
    parts.push(formatPassRate(`${(row.passRate * 100).toFixed(1)}%`));
  }
  if (row.speedTps !== null) {
    parts.push(formatSpeed(row.speedTps.toFixed(1)));
  }
  return parts.join(" · ");
}

export function StaticSearchView({ locale: explicitLocale }: { locale?: Locale }) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const searchPath = localizePath("/search", locale);
  const directoryPath = localizePath("/directory", locale);
  const benchmarksPath = localizePath("/benchmarks", locale);
  const blogPath = localizePath("/blog", locale);
  const router = useRouter();
  const feedSectionRef = useRef<HTMLElement>(null);
  const [queryString, setQueryString] = useState("");
  const [toolsState, setToolsState] = useState<SourceSlice<StaticToolRecord[]>>(() => ({
    data: peekStaticTools()?.tools ?? null,
    error: null,
  }));
  const [benchmarksState, setBenchmarksState] = useState<SourceSlice<AgentBenchmarkRecord[]>>(() => ({
    data: peekStaticBenchmarks()?.benchmarks ?? null,
    error: null,
  }));
  const [blogState, setBlogState] = useState<BlogSlice>(() => ({
    locale,
    data: peekStaticBlog(locale)?.posts ?? null,
    error: null,
  }));
  const [feedState, setFeedState] = useState<SourceSlice<StaticFeedRecord[]>>(() => ({
    data: peekStaticFeed()?.items ?? null,
    error: null,
  }));
  const [retryTick, setRetryTick] = useState(0);

  const handleQueryChange = useCallback((next: string) => {
    setQueryString(next);
  }, []);

  useEffect(() => {
    if (!consumeSearchInputFocusRequest()) return;
    const input = document.getElementById("site-search-input");
    if (input instanceof HTMLInputElement) {
      input.focus();
    }
  }, []);

  const { q, page } = useMemo(
    () => parseSearchFilters(searchParamsToRecord(new URLSearchParams(queryString))),
    [queryString],
  );

  const activeBlogData = blogState.locale === locale ? blogState.data : peekStaticBlog(locale)?.posts ?? null;
  const activeBlogError = blogState.locale === locale ? blogState.error : null;

  useEffect(() => {
    if (!q) return;
    const needTools = toolsState.data === null && !toolsState.error;
    const needBenchmarks = benchmarksState.data === null && !benchmarksState.error;
    const needBlog = activeBlogData === null && !activeBlogError;
    const needFeed = feedState.data === null && !feedState.error;
    if (!needTools && !needBenchmarks && !needBlog && !needFeed) return;

    let active = true;
    const fallbackErr = t.search.loadFailedFallback;

    void Promise.allSettled([
      needTools ? loadStaticTools() : Promise.resolve(null),
      needBenchmarks ? loadStaticBenchmarks() : Promise.resolve(null),
      needBlog ? loadStaticBlog(locale) : Promise.resolve(null),
      needFeed ? loadStaticFeed() : Promise.resolve(null),
    ]).then(([toolsRes, benchRes, blogRes, feedRes]) => {
      if (!active) return;
      if (needTools) {
        if (toolsRes.status === "fulfilled" && toolsRes.value) {
          setToolsState({ data: toolsRes.value.tools, error: null });
        } else if (toolsRes.status === "rejected") {
          const msg = toolsRes.reason instanceof Error ? toolsRes.reason.message : fallbackErr;
          setToolsState({ data: null, error: msg });
        }
      }
      if (needBenchmarks) {
        if (benchRes.status === "fulfilled" && benchRes.value) {
          setBenchmarksState({ data: benchRes.value.benchmarks, error: null });
        } else if (benchRes.status === "rejected") {
          const msg = benchRes.reason instanceof Error ? benchRes.reason.message : fallbackErr;
          setBenchmarksState({ data: null, error: msg });
        }
      }
      if (needBlog) {
        if (blogRes.status === "fulfilled" && blogRes.value) {
          setBlogState({ locale, data: blogRes.value.posts, error: null });
        } else if (blogRes.status === "rejected") {
          const msg = blogRes.reason instanceof Error ? blogRes.reason.message : fallbackErr;
          setBlogState({ locale, data: null, error: msg });
        }
      }
      if (needFeed) {
        if (feedRes.status === "fulfilled" && feedRes.value) {
          setFeedState({ data: feedRes.value.items, error: null });
        } else if (feedRes.status === "rejected") {
          const msg = feedRes.reason instanceof Error ? feedRes.reason.message : fallbackErr;
          setFeedState({ data: null, error: msg });
        }
      }
    });

    return () => {
      active = false;
    };
  }, [
    q,
    toolsState.data,
    toolsState.error,
    benchmarksState.data,
    benchmarksState.error,
    activeBlogData,
    activeBlogError,
    feedState.data,
    feedState.error,
    retryTick,
    locale,
    t.search.loadFailedFallback,
  ]);

  const hasAnyData =
    toolsState.data !== null ||
    benchmarksState.data !== null ||
    activeBlogData !== null ||
    feedState.data !== null;
  const allFailed =
    !hasAnyData &&
    Boolean(toolsState.error && benchmarksState.error && activeBlogError && feedState.error);
  const isAnyLoading =
    Boolean(q) &&
    ((toolsState.data === null && !toolsState.error) ||
      (benchmarksState.data === null && !benchmarksState.error) ||
      (activeBlogData === null && !activeBlogError) ||
      (feedState.data === null && !feedState.error));
  const hasPartialErrors = Boolean(
    toolsState.error || benchmarksState.error || activeBlogError || feedState.error,
  );

  const result = useMemo(() => {
    if (!q || !hasAnyData) return null;
    return searchStaticSite(
      {
        tools: toolsState.data ?? [],
        posts: activeBlogData ?? [],
        feed: feedState.data ?? [],
      },
      { q, page },
      STATIC_PAGE_SIZE.searchItems,
    );
  }, [q, page, hasAnyData, toolsState.data, activeBlogData, feedState.data]);

  const benchmarkMatches = useMemo((): { items: AgentBenchmarkRecord[]; total: number } => {
    if (!q || !benchmarksState.data) {
      return { items: [], total: 0 };
    }
    const all = matchBenchmarks(benchmarksState.data, q, benchmarksState.data.length);
    return { items: all.slice(0, BENCHMARK_SEARCH_LIMIT), total: all.length };
  }, [q, benchmarksState.data]);

  const toolTotal = result ? (result.toolTotal ?? result.tools.length) : 0;
  const benchmarkTotal = benchmarkMatches.total;
  const postTotal = result ? (result.postTotal ?? result.posts.length) : 0;
  const itemTotal = result?.itemTotal ?? 0;
  const resolvedPage = result?.page ?? page;
  const nothingFound =
    result !== null &&
    !hasPartialErrors &&
    !isAnyLoading &&
    toolTotal === 0 &&
    benchmarkTotal === 0 &&
    postTotal === 0 &&
    itemTotal === 0;
  const pages = totalPages(itemTotal, STATIC_PAGE_SIZE.searchItems);
  const isLoading = Boolean(q) && !hasAnyData && !allFailed;
  const totalHits = toolTotal + benchmarkTotal + postTotal + itemTotal;
  const hitCounts =
    result && totalHits > 0
      ? { tools: toolTotal, benchmarks: benchmarkTotal, posts: postTotal, items: itemTotal }
      : null;

  const retryTools = () => {
    setToolsState({ data: null, error: null });
    setRetryTick((tick) => tick + 1);
  };
  const retryBenchmarks = () => {
    setBenchmarksState({ data: null, error: null });
    setRetryTick((tick) => tick + 1);
  };
  const retryBlog = () => {
    setBlogState({ locale, data: null, error: null });
    setRetryTick((tick) => tick + 1);
  };
  const retryFeed = () => {
    setFeedState({ data: null, error: null });
    setRetryTick((tick) => tick + 1);
  };
  const retryAll = () => {
    setToolsState({ data: null, error: null });
    setBenchmarksState({ data: null, error: null });
    setBlogState({ locale, data: null, error: null });
    setFeedState({ data: null, error: null });
    setRetryTick((tick) => tick + 1);
  };

  const navigate = (href: string, anchor?: HTMLAnchorElement) => {
    router.push(asRoute(href), { scroll: false });
    if (anchor?.dataset.pageNav === "true") {
      scrollToListTop(feedSectionRef.current);
    }
  };

  const replaceNavigate = (href: string) => {
    router.replace(asRoute(href), { scroll: false });
  };

  const liveAnnouncement = !q
    ? ""
    : isLoading
      ? t.search.loadingIndex
      : nothingFound
        ? t.search.notFoundTitle(q)
        : totalHits > 0
          ? t.search.resultsSummary(totalHits)
          : "";

  return (
    <div onClick={(event) => interceptSamePathClick(event, searchPath, navigate)}>
      <SearchParamsSync onChange={handleQueryChange} />
      <OfflineNotice locale={locale} className="mt-rel-cluster" />
      <SearchStage locale={locale} counts={hitCounts}>
        <SearchForm
          action={searchPath}
          inputId="site-search-input"
          defaultValue={q}
          size="lg"
          className="w-full"
          locale={locale}
          debounceMs={200}
          onDebouncedQuery={(query) => replaceNavigate(buildHref(searchPath, { q: query || undefined }))}
          onSubmitQuery={(query) => navigate(buildHref(searchPath, { q: query || undefined }))}
        />
      </SearchStage>

      <span className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </span>

      {q && allFailed ? (
        <ListErrorStrip
          message={toolsState.error ?? t.search.loadFailedFallback}
          onRetry={retryAll}
          locale={locale}
          className="mt-rel-section"
        />
      ) : isLoading ? (
        <p className="mt-rel-section border-b border-rule pb-rel-section text-sm text-ink-3">
          {t.search.loadingIndex}
        </p>
      ) : result === null ? (
        <SearchScopeStrip locale={locale} />
      ) : nothingFound ? (
        <SearchEmptyState query={q} locale={locale} />
      ) : (
        <div className="mt-rel-section space-y-12">
          {isAnyLoading && totalHits === 0 && !hasPartialErrors && (
            <p className="border-b border-rule pb-rel-section text-sm text-ink-3">
              {t.search.loadingIndex}
            </p>
          )}

          {toolsState.error && (
            <ListErrorStrip
              message={t.search.sectionLoadFailed(t.search.toolsSection)}
              onRetry={retryTools}
              locale={locale}
            />
          )}

          {result.tools.length > 0 && (
            <section id="search-tools" className="scroll-mt-24">
              <SectionHeading
                title={t.search.toolsSection}
                note={t.search.toolsCount(toolTotal)}
                actions={
                  <Link href={asRoute(buildHref(directoryPath, { q }))} className="text-seal hover:underline">
                    {t.search.filterInDirectory}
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

          {benchmarksState.error && (
            <ListErrorStrip
              message={t.search.sectionLoadFailed(t.search.benchmarksSection)}
              onRetry={retryBenchmarks}
              locale={locale}
            />
          )}

          {benchmarkMatches.items.length > 0 && (
            <section id="search-benchmarks" className="scroll-mt-24">
              <SectionHeading
                title={t.search.benchmarksSection}
                note={t.search.benchmarksCount(benchmarkTotal)}
                actions={
                  <Link href={asRoute(benchmarksPath)} className="text-seal hover:underline">
                    {t.search.viewAllInBenchmarks}
                  </Link>
                }
              />
              <ul>
                {benchmarkMatches.items.map((row) => (
                  <ListRow
                    key={row.id}
                    href={resolveBenchmarkTrackHref(row.suite, locale)}
                    title={row.quantization ? `${row.modelTitle} (${row.quantization})` : row.modelTitle}
                    wrap
                    folio={formatBenchmarkFolio(
                      row,
                      t.search.benchmarkPassRate,
                      t.search.benchmarkSpeed,
                    )}
                  >
                    {[row.hardwareLabel, row.engine, row.suite].filter(Boolean).join(" · ")}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}

          {activeBlogError && (
            <ListErrorStrip
              message={t.search.sectionLoadFailed(t.search.blogSection)}
              onRetry={retryBlog}
              locale={locale}
            />
          )}

          {result.posts.length > 0 && (
            <section id="search-blog" className="scroll-mt-24">
              <SectionHeading
                title={t.search.blogSection}
                note={t.search.blogCount(postTotal)}
                actions={
                  postTotal > result.posts.length ? (
                    <Link href={asRoute(blogPath)} className="text-seal hover:underline">
                      {t.search.viewAllInBlog}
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
                    folio={`${formatFullDate(post.publishedAt, locale)} · ${t.search.readingTime(post.readingMinutes)}`}
                  >
                    {post.summary}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}

          {feedState.error && (
            <ListErrorStrip
              message={t.search.sectionLoadFailed(t.search.feedSection)}
              onRetry={retryFeed}
              locale={locale}
            />
          )}

          {itemTotal > 0 && (
            <section id="search-feed" ref={feedSectionRef} className="scroll-mt-24">
              <SectionHeading title={t.search.feedSection} note={t.search.feedCountNote(itemTotal)} />
              <ul>
                {result.items.map((item) => (
                  <FeedRow key={item.id} item={item} showSummary locale={locale} />
                ))}
              </ul>
              <Pagination
                page={resolvedPage}
                totalPages={pages}
                total={itemTotal}
                pageSize={STATIC_PAGE_SIZE.searchItems}
                hrefFor={(next) =>
                  `${buildHref(searchPath, { q, page: next > 1 ? next : undefined })}#search-feed`
                }
                locale={locale}
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
