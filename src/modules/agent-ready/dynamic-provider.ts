import "server-only";

import { asc, desc, eq } from "drizzle-orm";

import { feedItems, getDatabase, sources, tools, type Database } from "@/db";
import type { Locale } from "@/lib/i18n/config";
import { readAllBlogPosts } from "@/modules/blog/store";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";
import { getToolEnglishSearchFields } from "@/modules/i18n/catalog";
import {
  approvedItem,
  newestFirst,
  publishedTool,
  starsFirst,
  verifiedFirst,
} from "@/modules/search/search-queries";
import { mergeSearchFields } from "@/modules/search/tokenize";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

import { toAgentBenchmarkRecord } from "./markdown";
import type {
  AgentBenchmarkRecord,
  AgentBlogPostRecord,
  AgentDataProvider,
  AgentSiteSnapshot,
  AgentToolDetailRecord,
} from "./types";

function toAgentBlogPostRecords(posts: Awaited<ReturnType<typeof readAllBlogPosts>>): AgentBlogPostRecord[] {
  return posts.map((post) => ({
    slug: post.slug,
    issueNumber: post.issueNumber,
    title: post.title,
    description: post.description,
    summary: post.summary,
    author: post.author,
    tags: post.tags,
    publishedAt: post.publishedAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    readingMinutes: post.readingMinutes,
    searchTitle: post.searchTitle,
    searchBody: post.searchBody,
    body: post.body,
  }));
}

export async function loadAgentSiteSnapshot(
  db: Database = getDatabase(),
): Promise<AgentSiteSnapshot> {
  const [toolRows, blogEnRaw, blogZhRaw, feedRows, officialCatalog] = await Promise.all([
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
        featured: tools.featured,
        verifiedAt: tools.verifiedAt,
        updatedAt: tools.updatedAt,
        searchTitle: tools.searchTitle,
        searchBody: tools.searchBody,
      })
      .from(tools)
      .where(publishedTool)
      .orderBy(desc(tools.featured), starsFirst, verifiedFirst, asc(tools.slug)),
    readAllBlogPosts("en"),
    readAllBlogPosts("zh"),
    db
      .select({
        id: feedItems.id,
        sourceId: feedItems.sourceId,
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
        sourceName: sources.name,
        sourceTrust: sources.trust,
        searchTitle: feedItems.searchTitle,
        searchBody: feedItems.searchBody,
      })
      .from(feedItems)
      .innerJoin(sources, eq(sources.id, feedItems.sourceId))
      .where(approvedItem)
      .orderBy(...newestFirst),
    fetchOfficialCatalogData(),
  ]);

  const staticTools: StaticToolRecord[] = toolRows.map((row) => {
    const enSearch = getToolEnglishSearchFields(row.slug, row.name);
    return {
      slug: row.slug,
      name: row.name,
      tagline: row.tagline,
      category: row.category,
      platforms: row.platforms,
      license: row.license,
      isOpenSource: row.isOpenSource,
      pricing: row.pricing,
      hardware: row.hardware,
      stars: row.stars,
      featured: row.featured,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      searchTitle: mergeSearchFields(row.searchTitle, enSearch.searchTitle),
      searchBody: mergeSearchFields(row.searchBody, enSearch.searchBody),
    };
  });

  const toolDetails: AgentToolDetailRecord[] = toolRows.map((row) => ({
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    summary: row.summary,
    bestFor: row.bestFor,
    highlights: row.highlights,
    category: row.category,
    platforms: row.platforms,
    license: row.license,
    isOpenSource: row.isOpenSource,
    pricing: row.pricing,
    hardware: row.hardware,
    hardwareNote: row.hardwareNote,
    websiteUrl: row.websiteUrl,
    repoUrl: row.repoUrl,
    docsUrl: row.docsUrl,
    stars: row.stars,
    featured: row.featured,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  }));

  const staticFeed: StaticFeedRecord[] = feedRows.map((row) => ({
    id: row.id,
    sourceId: row.sourceId,
    url: row.url,
    title: row.title,
    titleZh: row.titleZh,
    excerpt: row.excerpt,
    summaryZh: row.summaryZh,
    author: row.author,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    itemType: row.itemType,
    score: row.score,
    isFeatured: row.isFeatured,
    sourceName: row.sourceName,
    sourceTrust: row.sourceTrust,
    searchTitle: row.searchTitle,
    searchBody: row.searchBody,
  }));

  const benchmarks: AgentBenchmarkRecord[] = officialCatalog.benchmarks.map(toAgentBenchmarkRecord);

  return {
    tools: staticTools,
    toolDetails,
    blogEn: toAgentBlogPostRecords(blogEnRaw),
    blogZh: toAgentBlogPostRecords(blogZhRaw),
    feed: staticFeed,
    benchmarks,
    generatedAt: new Date().toISOString(),
  };
}

export function createSnapshotAgentDataProvider(snapshot: AgentSiteSnapshot): AgentDataProvider {
  return {
    async getTools() {
      return snapshot.tools;
    },
    async getToolDetails() {
      return snapshot.toolDetails;
    },
    async getToolDetail(slug: string) {
      return snapshot.toolDetails.find((tool) => tool.slug === slug) ?? null;
    },
    async getBlogPosts(locale: Locale): Promise<StaticBlogRecord[]> {
      return locale === "zh" ? snapshot.blogZh : snapshot.blogEn;
    },
    async getFeed() {
      return snapshot.feed;
    },
    async getBenchmarks() {
      return snapshot.benchmarks;
    },
  };
}
