import Link from "next/link";
import { ArrowRight, Rss } from "lucide-react";
import type { Metadata } from "next";

import "@/components/blog/blog-layout.css";
import { BlogAuthorPopover } from "@/components/blog/blog-author-popover";
import { CropMarks } from "@/components/ui/crop-marks";
import { ListRow } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { Tag } from "@/components/ui/tag";
import { formatFullDate, formatShortDate } from "@/lib/format";
import { SITE, SITE_URL } from "@/lib/site";
import { getBlogAuthor } from "@/modules/blog/authors";
import { formatIssueNumber } from "@/modules/blog/parse";
import { listBlogPosts } from "@/modules/blog/posts";

export async function generateMetadata(): Promise<Metadata> {
  const description = `${SITE.name} 独家原创博客：围绕本地 AI 的硬件边界、量化、推理引擎与实战拆解。`;
  return {
    metadataBase: new URL(SITE_URL),
    title: "博客",
    description,
    alternates: {
      canonical: "/blog",
      types: {
        "application/rss+xml": `${SITE_URL}/blog/feed.xml`,
      },
    },
    openGraph: {
      type: "website",
      locale: "zh_CN",
      siteName: SITE.name,
      url: `${SITE_URL}/blog`,
      title: `博客 · ${SITE.name}`,
      description,
    },
  };
}

export default async function BlogIndexPage() {
  const posts = await listBlogPosts();
  const [lead, ...rest] = posts;
  const leadAuthor = lead ? getBlogAuthor(lead.author) : null;

  return (
    <div className="blog-route page-container pt-10 pb-0 lg:pt-14">
      <SectionHeading
        as="h1"
        title="博客"
        note={`本站独家原创 · 共 ${posts.length} 篇`}
        actions={
          <a
            href="/blog/feed.xml"
            className="inline-flex items-center gap-1.5 text-seal transition-colors hover:underline"
          >
            <Rss size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>订阅博客 RSS</span>
          </a>
        }
      />

      {!lead ? (
        <div className="mt-8 border-b border-rule py-10">
          <p className="font-display text-xl leading-snug">暂时还没有已发布的博客文章</p>
          <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-ink-2">
            可以先浏览{" "}
            <Link href="/benchmarks" className="text-seal hover:underline">
              实测榜单
            </Link>{" "}
            或{" "}
            <Link href="/directory" className="text-seal hover:underline">
              工具目录
            </Link>
            。
          </p>
        </div>
      ) : (
        <>
          <article className="relative mt-8 border border-rule-strong p-6 sm:p-8">
            <CropMarks />

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
              <h2 className="font-display text-[24px] leading-[1.22] font-semibold tracking-[-0.02em] text-balance sm:text-[30px]">
                <Link href={`/blog/${lead.slug}`} className="text-ink transition-colors hover:text-seal hover:underline">
                  {lead.title}
                </Link>
              </h2>
              <Tag tone="seal">{formatIssueNumber(lead.issueNumber)}</Tag>
            </div>

            <p className="mt-3 text-pretty text-base leading-relaxed text-ink-2">{lead.summary}</p>

            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs leading-5 tracking-[0.06em] text-ink-3">
              <span>{leadAuthor ? <BlogAuthorPopover author={leadAuthor} /> : lead.author}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={lead.publishedAt.toISOString()}>{formatFullDate(lead.publishedAt)}</time>
              <span aria-hidden="true">·</span>
              <span>约 {lead.readingMinutes} 分钟</span>
            </div>

            <div className="mt-6 flex flex-col gap-4 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between">
              {lead.tags.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label="文章标签">
                  {lead.tags.map((tag) => (
                    <li
                      key={tag}
                      className="border border-rule px-2 py-0.5 font-mono text-[11px] leading-5 tracking-[0.06em] text-ink-3"
                    >
                      {tag}
                    </li>
                  ))}
                </ul>
              ) : (
                <span />
              )}

              <Link
                href={`/blog/${lead.slug}`}
                className="inline-flex items-center gap-1.5 font-mono text-xs leading-5 tracking-[0.08em] text-seal transition-colors hover:text-ink hover:underline sm:shrink-0"
              >
                <span>阅读全文</span>
                <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </div>
          </article>

          {rest.length > 0 && (
            <section className="mt-14">
              <SectionHeading title="更多文章" note={`共 ${rest.length} 篇`} />
              <ul className="border-t border-rule">
                {rest.map((post) => (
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
                    folio={`${formatShortDate(post.publishedAt)} · 约 ${post.readingMinutes} 分钟`}
                  >
                    {post.summary}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
