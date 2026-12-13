import Link from "next/link";
import { ArrowUpRight, Star } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";

import { COMMUNITY_SPOTLIGHT_SLUG } from "@/components/site/community-tool-spotlight";
import { FeedRow } from "@/components/site/feed-row";
import { ToolLogo } from "@/components/site/tool-logo";
import { ToolRow } from "@/components/site/tool-row";
import { ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { CropMarks } from "@/components/ui/crop-marks";
import { JsonLd } from "@/components/ui/json-ld";
import { ListRow } from "@/components/ui/list-row";
import { ArticleSkeleton } from "@/components/ui/skeleton";
import { SectionHeading } from "@/components/ui/section-heading";
import { VerifyStamp } from "@/components/ui/stamp";
import {
  HARDWARE_HINTS,
  HARDWARE_LABELS,
  PLATFORM_LABELS,
  PRICING_LABELS,
  toolCategory,
} from "@/modules/content/contracts";
import { buildHref } from "@/modules/content/filters";
import { getRelatedTools, getTool, getToolFeed, getTopicNames } from "@/modules/content/queries";
import { getToolLogo } from "@/modules/content/tool-logos";
import { formatFullDate } from "@/lib/format";
import { atRequestTime } from "@/lib/request-time";
import { asRoute } from "@/lib/routes";
import { SITE_URL } from "@/lib/site";

type Props = PageProps<"/tools/[slug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const tool = await getTool(slug);
  if (!tool) return { title: "没有找到这个条目", robots: { index: false } };

  const canonical = `/tools/${slug}`;
  return {
    metadataBase: new URL(SITE_URL),
    title: `${tool.name}：${tool.tagline}`,
    description: tool.summary.slice(0, 150),
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "zh_CN",
      url: canonical,
      title: `${tool.name} · ${tool.tagline}`,
      description: tool.summary.slice(0, 150),
    },
  };
}

function Credit({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-l border-rule px-2.5 py-2 first:border-l-0 sm:px-3">
      <dt className="text-xs leading-[15px] tracking-[0.08em] text-ink-3">{label}</dt>
      <dd className="mt-0.5 text-xs leading-[15px] text-ink">{children}</dd>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="text-sm leading-6 text-ink">{children}</td>
    </tr>
  );
}

async function ToolBody({ params }: Pick<Props, "params">) {
  const { slug } = await params;
  await atRequestTime();
  const tool = await getTool(slug);
  if (!tool) notFound();

  const [related, feed, topicNames] = await Promise.all([
    getRelatedTools(tool),
    getToolFeed(tool),
    getTopicNames(tool.topicSlugs),
  ]);
  const category = toolCategory(tool.category);
  const canonical = `/tools/${slug}`;

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: tool.name,
          description: tool.summary,
          url: `${SITE_URL}${canonical}`,
          operatingSystem: tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join(", "),
          ...(tool.pricing === "open" || tool.pricing === "free"
            ? { offers: { "@type": "Offer", price: "0", priceCurrency: "CNY" } }
            : {}),
        }}
      />

      <nav aria-label="面包屑">
        <ol className="flex flex-wrap items-center gap-1.5 font-mono text-xs leading-5 text-ink-3">
          <li>
            <Link href="/directory" className="hover:text-ink">
              工具目录
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href={asRoute(buildHref("/directory", { category: tool.category }))} className="hover:text-ink">
              {category.label}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="text-ink">
            {tool.name}
          </li>
        </ol>
      </nav>

      <header className="relative mt-9 border border-rule-strong px-6 py-10 sm:px-10 sm:py-12 lg:pr-40">
        <CropMarks />
        <VerifyStamp
          date={tool.verifiedAt}
          className="pointer-events-none absolute -top-9 -right-2 h-24 w-24 sm:-top-11 sm:-right-11 sm:h-[132px] sm:w-[132px]"
        />
        {getToolLogo(tool.slug) ? (
          <div className="tool-logo-trigger flex flex-wrap items-center gap-4">
            <ToolLogo slug={tool.slug} name={tool.name} size="lg" eager />
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[36px] leading-[1.1] tracking-[-0.02em] text-balance sm:text-[44px]">
                {tool.name}
              </h1>
              {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
                <span className="bg-ink px-2 py-0.5 font-mono text-xs leading-5 tracking-[0.08em] text-paper">
                  社区出品
                </span>
              )}
            </div>
          </div>
        ) : (
          <h1 className="font-display text-[36px] leading-[1.1] tracking-[-0.02em] text-balance sm:text-[44px]">
            {tool.name}
          </h1>
        )}
        <p className="mt-3 max-w-[46ch] text-[17px] leading-relaxed text-ink-2">{tool.tagline}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <ButtonAnchor href={tool.websiteUrl} variant="solid">
            访问官网
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </ButtonAnchor>
          {tool.slug === COMMUNITY_SPOTLIGHT_SLUG && (
            <ButtonLink href="/benchmarks">社区测评榜</ButtonLink>
          )}
          {tool.repoUrl && <ButtonAnchor href={tool.repoUrl}>源码仓库</ButtonAnchor>}
          {tool.docsUrl && <ButtonAnchor href={tool.docsUrl}>文档</ButtonAnchor>}
        </div>
      </header>

      <dl className="grid grid-cols-2 border-y border-rule-strong sm:grid-cols-5">
        <Credit label="许可证">{tool.license}</Credit>
        <Credit label="平台">{tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join(" / ")}</Credit>
        <Credit label="开源">{tool.isOpenSource ? "是" : "否"}</Credit>
        <Credit label="收费">{PRICING_LABELS[tool.pricing]}</Credit>
        <Credit label="算力门槛">{HARDWARE_LABELS[tool.hardware]}</Credit>
      </dl>

      <div className="mt-12 grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="min-w-0 space-y-12">
          <section>
            <SectionHeading title="它是什么" />
            <p className="mt-5 max-w-[64ch] text-[16px] leading-[1.85]">{tool.summary}</p>
          </section>

          <section>
            <SectionHeading title="值得关注的理由" />
            <ul className="mt-5 space-y-3">
              {tool.highlights.map((highlight) => (
                <li key={highlight} className="flex gap-3">
                  <span className="mt-[0.72em] h-[7px] w-[7px] shrink-0 rounded-full bg-seal-pale" aria-hidden />
                  <p className="max-w-[62ch] text-[15px] leading-[1.8]">{highlight}</p>
                </li>
              ))}
            </ul>
          </section>

          {tool.hardwareNote && (
            <section>
              <SectionHeading title="算力要求" note={HARDWARE_HINTS[tool.hardware]} />
              <p className="mt-5 max-w-[64ch] text-[15px] leading-[1.85]">{tool.hardwareNote}</p>
            </section>
          )}

          <section className="border border-rule-strong px-6 py-6">
            <h2 className="font-display text-[22px] leading-7 tracking-[-0.02em]">适合谁</h2>
            <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-ink-2">{tool.bestFor}</p>
          </section>
        </div>

        <aside className="space-y-12">
          <section>
            <SectionHeading title="关键事实" />
            <table className="spec-table mt-3">
              <tbody>
                <Fact label="许可证">{tool.license}</Fact>
                <Fact label="平台">{tool.platforms.map((platform) => PLATFORM_LABELS[platform]).join("、")}</Fact>
                <Fact label="开源">{tool.isOpenSource ? "是" : "否"}</Fact>
                <Fact label="收费模式">{PRICING_LABELS[tool.pricing]}</Fact>
                <Fact label="算力门槛">
                  {HARDWARE_LABELS[tool.hardware]}
                  <span className="ml-2 text-[13px] text-ink-3">{HARDWARE_HINTS[tool.hardware]}</span>
                </Fact>
                {tool.stars !== null && (
                  <Fact label="GitHub 星标">
                    <span className="inline-flex items-center gap-1.5">
                      <Star className="h-3.5 w-3.5 text-seal" strokeWidth={1.5} aria-hidden />
                      {tool.stars.toLocaleString("en-US")}
                    </span>
                    {tool.starsFetchedAt && (
                      <span className="mt-0.5 block text-xs leading-5 text-ink-3">抓取于 {formatFullDate(tool.starsFetchedAt)}</span>
                    )}
                  </Fact>
                )}
                <Fact label="信息核实于">{tool.verifiedAt ? formatFullDate(tool.verifiedAt) : "尚未标注"}</Fact>
              </tbody>
            </table>
          </section>

          <section>
            <SectionHeading title="相关专题" />
            {tool.topicSlugs.length === 0 ? (
              <p className="mt-4 text-sm leading-relaxed text-ink-3">这个条目还没有归到任何专题。</p>
            ) : (
              <ul className="mt-3 border-t border-rule">
                {tool.topicSlugs.map((topicSlug) => (
                  <ListRow key={topicSlug} size="sm" href={`/topics/${topicSlug}`} title={topicNames[topicSlug] ?? topicSlug} />
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-16">
          <SectionHeading title="同类工具" note={category.label} />
          <ul className="grid grid-cols-1 gap-x-10 border-t border-rule sm:grid-cols-2">
            {related.map((item) => (
              <ToolRow key={item.slug} tool={item} compact />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-16">
        <SectionHeading title="相关动态" note="最新在前" />
        {feed.length === 0 ? (
          <p className="mt-4 text-sm leading-relaxed text-ink-3">暂时没有提到这个工具的已发布动态。</p>
        ) : (
          <ul className="border-t border-rule">
            {feed.map((item) => (
              <FeedRow key={item.id} item={item} showSummary />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function ToolPage({ params }: Props) {
  return (
    <article className="page-container py-10 lg:py-14">
      <Suspense fallback={<ArticleSkeleton />}>
        <ToolBody params={params} />
      </Suspense>
    </article>
  );
}
