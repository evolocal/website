import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";

import { buildDocsPageGroups } from "@/components/docs/build-docs-nav";
import { DocsLayout } from "@/components/docs/docs-layout";
import { FeedRow } from "@/components/site/feed-row";
import { ReadingProgress } from "@/components/site/reading-progress";
import { ToolLogo } from "@/components/site/tool-logo";
import { ToolFolio } from "@/components/site/tool-row";
import { ListRow } from "@/components/ui/list-row";
import { TopicMarkdown } from "@/components/ui/markdown";
import { SectionHeading } from "@/components/ui/section-heading";
import { ArticleSkeleton } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/tag";
import { formatFullDate } from "@/lib/format";
import { atRequestTime } from "@/lib/request-time";
import { asRoute } from "@/lib/routes";
import { shareCardImages, SITE, SITE_URL } from "@/lib/site";
import { extractHeadings, extractRefs, resolveRefs } from "@/modules/content/markdown";
import {
  getToolNames,
  getTopic,
  getTopicFeed,
  getTopicNames,
  getTopicTools,
  listTopics,
} from "@/modules/content/queries";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const topic = await getTopic(slug);
  if (!topic) return { title: "没有找到这篇专题", robots: { index: false } };

  const canonical = `/topics/${slug}`;
  return {
    metadataBase: new URL(SITE_URL),
    title: topic.name,
    description: topic.summary,
    alternates: { canonical },
    openGraph: {
      images: shareCardImages(),
      type: "article",
      locale: "zh_CN",
      url: canonical,
      title: `${topic.name} · ${topic.kicker}`,
      description: topic.summary,
      modifiedTime: topic.updatedAt.toISOString(),
    },
  };
}

async function TopicBody({ params }: Pick<Props, "params">) {
  const { slug } = await params;
  await atRequestTime();
  const topic = await getTopic(slug);
  if (!topic) notFound();

  const refs = extractRefs(topic.body);
  const [toolNames, topicNames, tools, feed, topicList] = await Promise.all([
    getToolNames([...refs.tools]),
    getTopicNames([...refs.topics]),
    getTopicTools(slug, 60),
    getTopicFeed(slug),
    listTopics(),
  ]);
  const markdown = resolveRefs(topic.body, {
    tool: (ref) => toolNames[ref] ?? null,
    topic: (ref) => topicNames[ref] ?? null,
  });
  const headings = extractHeadings(markdown);
  const groups = buildDocsPageGroups(topicList);
  const position = topicList.findIndex((item) => item.slug === slug);
  const previousTopic = position > 0 ? topicList[position - 1] : null;
  const nextTopic = position >= 0 && position < topicList.length - 1 ? topicList[position + 1] : null;

  const previousLink = previousTopic
    ? {
        href: `/topics/${previousTopic.slug}`,
        label: "上一篇 · 建议先读",
        title: previousTopic.name,
      }
    : {
        href: "/",
        label: "上一页 · 返回首页",
        title: `${SITE.name} 首页`,
      };

  const nextLink = nextTopic
    ? {
        href: `/topics/${nextTopic.slug}`,
        label: "下一篇 · 接着读",
        title: nextTopic.name,
      }
    : null;

  return (
    <>
      <ReadingProgress />

      <DocsLayout
        groups={groups}
        currentHref={`/topics/${slug}`}
        headings={headings}
        previous={previousLink}
        next={nextLink}
        banner={
          <>
            <nav aria-label="面包屑">
              <ol className="flex flex-wrap items-center gap-rel-atomic font-mono text-xs leading-5 text-ink-3">
                <li>
                  <Link href={asRoute("/topics")} className="hover:text-ink">
                    技术方案
                  </Link>
                </li>
                <li aria-hidden>/</li>
                <li aria-current="page" className="text-ink">
                  {topic.name}
                </li>
              </ol>
            </nav>

            <header className="mt-5">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
                <h1 className="font-display text-[32px] leading-[1.18] font-semibold tracking-[-0.02em] text-balance sm:text-[36px]">
                  {topic.name}
                </h1>
                <Tag tone="seal">{topic.kicker}</Tag>
              </div>
              <p className="mt-3 text-pretty text-lg leading-relaxed text-ink-2">
                {topic.summary}
              </p>
              <p className="mt-3 font-mono text-[13px] leading-6 text-ink-3">
                更新于 {formatFullDate(topic.updatedAt)} · 相关工具 {tools.length} 个
              </p>
            </header>
          </>
        }
      >
        <div className="min-w-0">
          <TopicMarkdown markdown={markdown} />
        </div>

        {(tools.length > 0 || feed.length > 0) && (
          <div className="relative mt-16 grid grid-cols-1 gap-12 border-t border-rule-strong pt-8 lg:grid-cols-2 lg:gap-10">
            <span aria-hidden className="absolute top-0 bottom-0 left-1/2 hidden w-px bg-rule-strong lg:block" />

            {tools.length > 0 && (
              <section>
                <SectionHeading title="这篇专题涉及的工具" note={`共 ${tools.length} 个`} />
                <ul className="mt-4 border-t border-rule">
                  {tools.map((tool) => (
                    <ListRow
                      key={tool.slug}
                      size="sm"
                      href={`/tools/${tool.slug}`}
                      title={tool.name}
                      media={<ToolLogo slug={tool.slug} name={tool.name} size="xs" />}
                      folio={<ToolFolio tool={tool} mode="short" />}
                    />
                  ))}
                </ul>
              </section>
            )}

            <section>
              <SectionHeading title="相关动态" note="最新在前" />
              {feed.length === 0 ? (
                <p className="mt-4 text-sm leading-relaxed text-ink-3">这个专题下暂时没有已发布的动态。</p>
              ) : (
                <ul className="mt-4 border-t border-rule">
                  {feed.map((item) => (
                    <FeedRow key={item.id} item={item} showSummary={false} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DocsLayout>
    </>
  );
}

export default function TopicPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="docs-shell py-8">
          <ArticleSkeleton />
        </div>
      }
    >
      <TopicBody params={params} />
    </Suspense>
  );
}
