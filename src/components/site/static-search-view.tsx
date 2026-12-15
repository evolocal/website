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

const SUGGESTIONS = ["量化", "ollama", "RAG", "图像生成", "语音", "硬件"];

function Suggestions({ title }: { title: string }) {
  return (
    <div className="border-b border-rule py-8">
      <p className="font-display text-xl leading-snug">{title}</p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {SUGGESTIONS.map((term) => (
          <li key={term}>
            <Link
              href={asRoute(buildHref("/search", { q: term }))}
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
  tools: StaticToolRecord[];
  posts: StaticBlogRecord[];
  feed: StaticFeedRecord[];
}

export function StaticSearchView() {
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

  useEffect(() => {
    if (!q || bundle) return;
    let active = true;
    Promise.all([loadStaticTools(), loadStaticBlog(), loadStaticFeed()])
      .then(([toolsData, blogData, feedData]) => {
        if (active) {
          setBundle({
            tools: toolsData.tools,
            posts: blogData.posts,
            feed: feedData.items,
          });
          setLoadError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "加载搜索索引失败");
      });
    return () => {
      active = false;
    };
  }, [q, bundle, retryTick]);

  const result = useMemo(() => {
    if (!q || !bundle) return null;
    return searchStaticSite(bundle, { q, page }, STATIC_PAGE_SIZE.searchItems);
  }, [q, page, bundle]);

  const nothingFound =
    result !== null &&
    result.tools.length === 0 &&
    result.posts.length === 0 &&
    result.items.length === 0;
  const pages = totalPages(result?.itemTotal ?? 0, STATIC_PAGE_SIZE.searchItems);
  const activeLoadError = Boolean(q) && !bundle ? loadError : null;
  const isLoading = Boolean(q) && !bundle && !activeLoadError;

  const retryLoad = () => {
    setLoadError(null);
    setRetryTick((tick) => tick + 1);
  };

  const navigate = (href: string) => {
    router.push(asRoute(href), { scroll: false });
  };

  return (
    <div onClick={(event) => interceptSamePathClick(event, "/search", navigate)}>
      <SearchParamsSync onChange={handleQueryChange} />
      <SearchForm
        action="/search"
        defaultValue={q}
        className="mt-6 max-w-xl"
        onSubmitQuery={(query) => navigate(buildHref("/search", { q: query || undefined }))}
      />

      {activeLoadError ? (
        <div className="mt-6 border-b border-rule py-8">
          <p className="text-sm text-red">{activeLoadError}</p>
          <Button size="sm" onClick={retryLoad} className="mt-3">
            重试加载索引
          </Button>
        </div>
      ) : isLoading ? (
        <p className="mt-6 border-b border-rule py-8 text-sm text-ink-3">正在检索全站索引…</p>
      ) : result === null ? (
        <div className="mt-6">
          <Suggestions title="想找什么？可以从这几个词开始" />
        </div>
      ) : nothingFound ? (
        <div className="mt-6">
          <div className="border-b border-rule py-8">
            <p className="font-display text-xl leading-snug">没有找到和“{q}”相关的内容</p>
            <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-2">
              试试更短的关键词，或者用英文术语：工具名、模型名、格式名都可以。
            </p>
          </div>
          <Suggestions title="换个词试试" />
        </div>
      ) : (
        <div className="mt-8 space-y-12">
          {result.tools.length > 0 && (
            <section>
              <SectionHeading
                title="工具"
                note={`${result.tools.length} 个`}
                actions={
                  <Link href={asRoute(buildHref("/directory", { q }))} className="text-seal hover:underline">
                    在目录里筛选
                  </Link>
                }
              />
              <ul className="border-t border-rule">
                {result.tools.map((tool) => (
                  <ToolRow key={tool.slug} tool={tool} />
                ))}
              </ul>
            </section>
          )}

          {result.posts.length > 0 && (
            <section>
              <SectionHeading title="博客" note={`${result.posts.length} 篇`} />
              <ul className="border-t border-rule">
                {result.posts.map((post) => (
                  <ListRow
                    key={post.slug}
                    href={`/blog/${post.slug}`}
                    title={post.title}
                    wrap
                    leading={
                      <span className="shrink-0 font-mono text-xs leading-6 tracking-[0.08em] text-seal">
                        {formatIssueNumber(post.issueNumber)}
                      </span>
                    }
                    folio={`${formatFullDate(post.publishedAt)} · 约 ${post.readingMinutes} 分钟`}
                  >
                    {post.summary}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}

          {result.items.length > 0 && (
            <section>
              <SectionHeading title="动态" note={`共 ${result.itemTotal} 条 · 按相关度排序`} />
              <ul className="border-t border-rule">
                {result.items.map((item) => (
                  <FeedRow key={item.id} item={item} showSummary />
                ))}
              </ul>
              <Pagination
                page={page}
                totalPages={pages}
                hrefFor={(next) => buildHref("/search", { q, page: next > 1 ? next : undefined })}
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
