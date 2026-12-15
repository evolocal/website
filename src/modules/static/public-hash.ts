import { createHash } from "node:crypto";
import { asc, eq } from "drizzle-orm";

import { feedItems, sources, tools, topics, type Database } from "@/db";
import { formatIsoDate } from "@/lib/format";
import { readAllBlogPosts } from "@/modules/blog/store";
import { fetchOfficialCatalogSha256 } from "@/modules/community/official-catalog";
import { getToolEnOverlay, getTopicEnOverlay } from "@/modules/i18n/catalog";
import { newestFirst } from "@/modules/search/search-queries";

export interface PublicContentFingerprint {
  hash: string;
  officialCatalogSha256: string | null;
  counts: {
    tools: number;
    topics: number;
    posts: number;
    feedItems: number;
  };
}

export function hashPublicContentPayload(payload: {
  tools: unknown[];
  topics: unknown[];
  posts: unknown[];
  postsZh?: unknown[];
  feedItems: unknown[];
  officialCatalogSha256: string | null;
}): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export async function computePublicContentHash(
  db: Database,
  options?: { officialCatalogSha256?: string | null },
): Promise<PublicContentFingerprint> {
  const catalogShaPromise =
    options && "officialCatalogSha256" in options
      ? Promise.resolve(options.officialCatalogSha256 ?? null)
      : fetchOfficialCatalogSha256();
  const [toolRows, topicRows, blogPostsEn, blogPostsZh, feedRows, officialCatalogSha256] =
    await Promise.all([
      db
        .select({
          slug: tools.slug,
          name: tools.name,
          tagline: tools.tagline,
          summary: tools.summary,
          bestFor: tools.bestFor,
          highlights: tools.highlights,
          category: tools.category,
          platforms: tools.platforms,
          license: tools.license,
          isOpenSource: tools.isOpenSource,
          pricing: tools.pricing,
          hardware: tools.hardware,
          hardwareNote: tools.hardwareNote,
          websiteUrl: tools.websiteUrl,
          repoUrl: tools.repoUrl,
          docsUrl: tools.docsUrl,
          stars: tools.stars,
          starsFetchedAt: tools.starsFetchedAt,
          topicSlugs: tools.topicSlugs,
          featured: tools.featured,
          verifiedAt: tools.verifiedAt,
          updatedAt: tools.updatedAt,
        })
        .from(tools)
        .where(eq(tools.published, true))
        .orderBy(asc(tools.slug)),
      db
        .select({ slug: topics.slug, name: topics.name })
        .from(topics)
        .where(eq(topics.published, true))
        .orderBy(asc(topics.sortOrder), asc(topics.id)),
      readAllBlogPosts("en"),
      readAllBlogPosts("zh"),
      db
        .select({
          id: feedItems.id,
          sourceId: feedItems.sourceId,
          sourceName: sources.name,
          sourceTrust: sources.trust,
          url: feedItems.url,
          title: feedItems.title,
          titleZh: feedItems.titleZh,
          excerpt: feedItems.excerpt,
          summaryZh: feedItems.summaryZh,
          author: feedItems.author,
          publishedAt: feedItems.publishedAt,
          itemType: feedItems.itemType,
          score: feedItems.score,
          isFeatured: feedItems.isFeatured,
          topicSlugs: feedItems.topicSlugs,
        })
        .from(feedItems)
        .innerJoin(sources, eq(sources.id, feedItems.sourceId))
        .where(eq(feedItems.status, "approved"))
        .orderBy(...newestFirst),
      catalogShaPromise,
    ]);

  const mapPost = (post: (typeof blogPostsEn)[number]) => ({
    slug: post.slug,
    issueNumber: post.issueNumber,
    title: post.title,
    description: post.description,
    summary: post.summary,
    author: post.author,
    tags: post.tags,
    publishedAt: post.publishedAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    body: post.body,
  });

  const hash = hashPublicContentPayload({
    tools: toolRows.map((row) => ({
      ...row,
      enOverlay: getToolEnOverlay(row.slug),
      // starsFetchedAt 按页面展示的日期粒度入哈希，同日重复刷新星标不触发重构建。
      starsFetchedAt: row.starsFetchedAt ? formatIsoDate(row.starsFetchedAt) : null,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    })),
    topics: topicRows.map((row) => ({
      ...row,
      enOverlay: getTopicEnOverlay(row.slug),
    })),
    posts: blogPostsEn.map(mapPost),
    postsZh: blogPostsZh.map(mapPost),
    feedItems: feedRows.map((row) => ({
      ...row,
      publishedAt: row.publishedAt?.toISOString() ?? null,
    })),
    officialCatalogSha256,
  });

  return {
    hash,
    officialCatalogSha256,
    counts: {
      tools: toolRows.length,
      topics: topicRows.length,
      posts: blogPostsEn.length,
      feedItems: feedRows.length,
    },
  };
}
