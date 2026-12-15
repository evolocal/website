import { Suspense } from "react";
import type { Metadata } from "next";

import { buildDocsPageGroups } from "@/components/docs/build-docs-nav";
import { DocsLayout } from "@/components/docs/docs-layout";
import { ListRow } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListSkeleton } from "@/components/ui/skeleton";
import { atRequestTime } from "@/lib/request-time";
import { SITE, SITE_URL } from "@/lib/site";
import { getTopicToolCounts, listTopics } from "@/modules/content/queries";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(SITE_URL),
    title: "技术方案",
    description: "讲清本地 AI 各条技术路线上的取舍：推理方案怎么选、量化与模型格式、按硬件选型、本地知识库、编程 Agent、图像生成与语音。",
    alternates: { canonical: "/topics" },
  };
}

async function TopicIndexBody() {
  await atRequestTime();
  const [topicList, counts] = await Promise.all([listTopics(), getTopicToolCounts()]);
  const groups = buildDocsPageGroups(topicList);
  const firstTopic = topicList[0] ?? null;

  return (
    <DocsLayout
      groups={groups}
      currentHref="/topics"
      headings={[]}
      banner={
        <header>
          <SectionHeading as="h1" title="技术方案" note="按建议阅读顺序" />
          <p className="mt-4 max-w-[56ch] text-[15px] leading-relaxed text-ink-2">
            专题讲的是取舍：一条路线上有哪几种做法，各自在什么条件下更合适。每篇都以一张对比表和按场景给出的选择建议收尾，
            文中提到的工具都能点进目录查看详情。
          </p>
        </header>
      }
      previous={{
        href: "/",
        label: "返回首页",
        title: `${SITE.name} 首页`,
      }}
      next={
        firstTopic
          ? {
              href: `/topics/${firstTopic.slug}`,
              label: "第一篇 · 开始阅读",
              title: firstTopic.name,
            }
          : null
      }
    >
      {topicList.length === 0 ? (
        <p className="border-b border-rule py-6 text-sm leading-relaxed text-ink-2">
          专题正在编写中。每一篇都会按同一个结构写：解决什么问题、先弄清的概念、方案对比、怎么选、常见误区、延伸阅读。
        </p>
      ) : (
        <ol className="border-t border-rule">
          {topicList.map((topic, index) => (
            <ListRow
              key={topic.slug}
              href={`/topics/${topic.slug}`}
              wrap
              leading={
                <span className="w-7 shrink-0 font-mono text-sm leading-6 text-seal tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
              }
              title={topic.name}
              folio={`${counts[topic.slug] ?? 0} 个工具`}
            >
              {topic.summary}
            </ListRow>
          ))}
        </ol>
      )}
    </DocsLayout>
  );
}

export default function TopicsPage() {
  return (
    <Suspense
      fallback={
        <div className="docs-shell py-8">
          <ListSkeleton rows={8} />
        </div>
      }
    >
      <TopicIndexBody />
    </Suspense>
  );
}
