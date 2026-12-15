import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";

import { FeedRow } from "@/components/site/feed-row";
import { StaticSearchView } from "@/components/site/static-search-view";
import { ToolRow } from "@/components/site/tool-row";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { ListSkeleton } from "@/components/ui/skeleton";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListRow } from "@/components/ui/list-row";
import { IS_STATIC_EXPORT } from "@/lib/static-export";
import { formatFullDate } from "@/lib/format";
import { formatIssueNumber } from "@/modules/blog/parse";
import { buildHref, parseSearchFilters, totalPages } from "@/modules/content/filters";
import { PAGE_SIZE, searchAll } from "@/modules/content/queries";
import { asRoute } from "@/lib/routes";
import { SITE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(SITE_URL),
    title: "搜索",
    robots: { index: false, follow: true },
  };
}

type Props = PageProps<"/search">;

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

async function SearchBody({ searchParams }: Pick<Props, "searchParams">) {
  const { q, page } = parseSearchFilters(await searchParams);
  const result = q ? await searchAll({ q, page }) : null;
  const nothingFound =
    result !== null &&
    result.tools.length === 0 &&
    result.posts.length === 0 &&
    result.items.length === 0;
  const pages = totalPages(result?.itemTotal ?? 0, PAGE_SIZE.searchItems);

  return (
    <>
      <SearchForm action="/search" defaultValue={q} className="mt-6 max-w-xl" />

      {result === null ? (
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
    </>
  );
}

export default function SearchPage({ searchParams }: Props) {
  return (
    <div className="page-container py-10 lg:py-14">
      <SectionHeading as="h1" title="搜索" note="工具、博客、动态" />
      <Suspense fallback={<ListSkeleton rows={6} className="mt-8" />}>
        {IS_STATIC_EXPORT ? <StaticSearchView /> : <SearchBody searchParams={searchParams} />}
      </Suspense>
    </div>
  );
}
