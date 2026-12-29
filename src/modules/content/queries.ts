import { and, asc, count, desc, eq, lte, max, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";

import { feedItems, getDatabase, sources, tools } from "@/db";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import type { BlogPostSummary } from "@/modules/blog/parse";
import { searchBlogPostsWithTotal } from "@/modules/blog/posts";
import { tokenize } from "@/modules/search/tokenize";
import {
  approvedItem,
  countSearchFeedItems,
  countSearchTools,
  feedListColumns,
  listToolFeedLatest,
  listToolsPage,
  newestFirst,
  publishedTool,
  searchFeedItems,
  searchTools,
  starsFirst,
  toolListColumns,
  verifiedFirst,
} from "@/modules/search/search-queries";
import { parseQuery } from "@/modules/search/relevance";

import { PAGE_SIZE, SEARCH_LIMITS, type HardwareTier, type Platform, type PricingModel } from "./contracts";
import {
  clampPage,
  parseStrictPositiveInt,
  type FeedFilters,
  type SearchFilters,
  type ToolFilters,
} from "./filters";
import { RSS_LIMIT } from "./rss";

export type { FeedItemListItem, ToolListItem } from "@/modules/search/search-queries";
import type { FeedItemListItem, ToolListItem } from "@/modules/search/search-queries";

export type ToolRow = typeof tools.$inferSelect;
export type FeedItemRow = typeof feedItems.$inferSelect;

const toolDetailColumns = {
  id: tools.id,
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
  repoFullName: tools.repoFullName,
  docsUrl: tools.docsUrl,
  stars: tools.stars,
  starsFetchedAt: tools.starsFetchedAt,
  featured: tools.featured,
  published: tools.published,
  verifiedAt: tools.verifiedAt,
  createdAt: tools.createdAt,
  updatedAt: tools.updatedAt,
};

export type ToolDetail = Omit<ToolRow, "searchTitle" | "searchBody" | "searchVector" | "searchTitleVector">;

export const CONTENT_TAG = "content";
export const FEED_TAG = "feed";

export { PAGE_SIZE };

export interface ToolFacets {
  total: number;
  categories: Record<string, number>;
  platforms: Record<Platform, number>;
  pricing: Record<PricingModel, number>;
  hardware: Record<HardwareTier, number>;
  open: number;
}

export interface FeedFacets {
  types: Record<string, number>;
  sources: Array<{ id: number; name: string }>;
}

export interface SearchResults {
  query: string;
  tools: ToolListItem[];
  toolTotal?: number;
  posts: BlogPostSummary[];
  postTotal?: number;
  items: FeedItemListItem[];
  itemTotal: number;
  page?: number;
}

export async function listTools(
  filters: ToolFilters,
): Promise<{ items: ToolListItem[]; total: number; page: number; pageSize: number }> {
  "use cache";
  cacheLife("days");
  cacheTag(CONTENT_TAG);
  const pageSize = filters.pageSize ?? PAGE_SIZE.tools;
  const query = parseQuery(filters.q);
  if (filters.q?.trim() && !query) return { items: [], total: 0, page: 1, pageSize };
  const requestedPage = Number.isFinite(filters.page) ? Math.max(1, Math.trunc(filters.page)) : 1;
  const first = await listToolsPage(
    getDatabase(),
    filters,
    query,
    pageSize,
    (requestedPage - 1) * pageSize,
  );
  const resolvedPage = clampPage(requestedPage, first.total, pageSize);
  if (resolvedPage !== requestedPage && first.total > 0) {
    const clamped = await listToolsPage(
      getDatabase(),
      filters,
      query,
      pageSize,
      (resolvedPage - 1) * pageSize,
    );
    return { items: clamped.items, total: clamped.total, page: resolvedPage, pageSize };
  }
  return { items: first.items, total: first.total, page: resolvedPage, pageSize };
}

function isSafeDynamicKey(key: string): boolean {
  return Boolean(key) && key !== "__proto__" && key !== "constructor" && key !== "prototype";
}

export async function getToolFacets(): Promise<ToolFacets> {
  "use cache";
  cacheLife("days");
  cacheTag(CONTENT_TAG);
  const rows = await getDatabase()
    .select({
      category: tools.category,
      platforms: tools.platforms,
      pricing: tools.pricing,
      hardware: tools.hardware,
      isOpenSource: tools.isOpenSource,
    })
    .from(tools)
    .where(publishedTool);

  const facets: ToolFacets = {
    total: rows.length,
    categories: {},
    platforms: { macos: 0, windows: 0, linux: 0, docker: 0, ios: 0, android: 0, web: 0 },
    pricing: { open: 0, free: 0, freemium: 0, paid: 0 },
    hardware: { cpu: 0, gpu: 0, "high-end": 0, none: 0 },
    open: 0,
  };
  for (const row of rows) {
    if (isSafeDynamicKey(row.category)) {
      const currentCount = Object.hasOwn(facets.categories, row.category)
        ? facets.categories[row.category] ?? 0
        : 0;
      facets.categories[row.category] = currentCount + 1;
    }
    if (Object.hasOwn(facets.pricing, row.pricing)) {
      facets.pricing[row.pricing] += 1;
    }
    if (Object.hasOwn(facets.hardware, row.hardware)) {
      facets.hardware[row.hardware] += 1;
    }
    if (row.isOpenSource) facets.open += 1;
    for (const platform of row.platforms) {
      if (Object.hasOwn(facets.platforms, platform)) {
        facets.platforms[platform] += 1;
      }
    }
  }
  return facets;
}

export async function getTool(slug: string): Promise<ToolDetail | null> {
  "use cache";
  cacheLife("days");
  cacheTag(CONTENT_TAG);
  const rows = await getDatabase()
    .select(toolDetailColumns)
    .from(tools)
    .where(and(publishedTool, eq(tools.slug, slug)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getRelatedTools(tool: Pick<ToolRow, "id" | "category">, limit = 6): Promise<ToolListItem[]> {
  "use cache";
  cacheLife("days");
  cacheTag(CONTENT_TAG);
  return getDatabase()
    .select(toolListColumns)
    .from(tools)
    .where(and(publishedTool, eq(tools.category, tool.category), sql`${tools.id} <> ${tool.id}`))
    .orderBy(desc(tools.featured), starsFirst, asc(tools.name), asc(tools.slug))
    .limit(limit);
}

export async function getToolFeed(tool: Pick<ToolRow, "name">, limit = 5): Promise<FeedItemListItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FEED_TAG);
  const token = tokenize(tool.name).find((part) => part.length >= 4);
  if (!token) return [];
  const query = parseQuery(token);
  if (!query) return [];
  return listToolFeedLatest(getDatabase(), query, limit);
}

export async function listFeedItems(filters: FeedFilters): Promise<{
  items: FeedItemListItem[];
  total: number;
  page: number;
  pageSize: number;
  snapshotBefore?: number;
}> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FEED_TAG);
  const pageSize = filters.pageSize ?? PAGE_SIZE.feed;
  const conditions = [approvedItem];
  if (filters.source) conditions.push(eq(feedItems.sourceId, filters.source));
  if (filters.type) conditions.push(eq(feedItems.itemType, filters.type));
  if (filters.before) conditions.push(lte(feedItems.id, filters.before));
  const where = and(...conditions);
  const order = filters.sort === "score" ? [desc(feedItems.score), ...newestFirst] : [...newestFirst];
  const requestedPage = Number.isFinite(filters.page) ? Math.max(1, Math.trunc(filters.page)) : 1;
  const db = getDatabase();
  const totals = await db
    .select({ total: count(), maxId: max(feedItems.id) })
    .from(feedItems)
    .where(where);
  const total = totals[0]?.total ?? 0;
  const maxId = parseStrictPositiveInt(totals[0]?.maxId, Number.MAX_SAFE_INTEGER);
  const resolvedPage = clampPage(requestedPage, total, pageSize);
  const items =
    total === 0
      ? []
      : await db
          .select(feedListColumns)
          .from(feedItems)
          .innerJoin(sources, eq(sources.id, feedItems.sourceId))
          .where(where)
          .orderBy(...order)
          .limit(pageSize)
          .offset((resolvedPage - 1) * pageSize);
  const snapshotBefore = filters.before ?? (filters.sort === "latest" ? maxId : undefined);
  return { items, total, page: resolvedPage, pageSize, snapshotBefore };
}

export async function getFeedFacets(): Promise<FeedFacets> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FEED_TAG);
  const rows = await getDatabase()
    .select({ itemType: feedItems.itemType, sourceId: sources.id, sourceName: sources.name })
    .from(feedItems)
    .innerJoin(sources, eq(sources.id, feedItems.sourceId))
    .where(approvedItem);

  const facets: FeedFacets = { types: {}, sources: [] };
  const sourceNames = new Map<number, string>();
  for (const row of rows) {
    if (isSafeDynamicKey(row.itemType)) {
      const currentCount = Object.hasOwn(facets.types, row.itemType)
        ? facets.types[row.itemType] ?? 0
        : 0;
      facets.types[row.itemType] = currentCount + 1;
    }
    if (!sourceNames.has(row.sourceId)) sourceNames.set(row.sourceId, row.sourceName);
  }
  facets.sources = [...sourceNames].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return facets;
}

export async function searchAll(
  filters: SearchFilters,
  locale: Locale = DEFAULT_LOCALE,
): Promise<SearchResults> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CONTENT_TAG, FEED_TAG);
  const query = parseQuery(filters.q);
  if (!query) {
    return {
      query: filters.q,
      tools: [],
      toolTotal: 0,
      posts: [],
      postTotal: 0,
      items: [],
      itemTotal: 0,
      page: 1,
    };
  }

  const db = getDatabase();
  const [toolRows, toolTotal, postResult, itemTotal] = await Promise.all([
    searchTools(db, query, SEARCH_LIMITS.tools),
    countSearchTools(db, query),
    searchBlogPostsWithTotal(filters.q, SEARCH_LIMITS.posts, locale),
    countSearchFeedItems(db, query),
  ]);
  const resolvedPage = clampPage(filters.page, itemTotal, PAGE_SIZE.searchItems);
  const items =
    itemTotal === 0
      ? []
      : await searchFeedItems(
          db,
          query,
          PAGE_SIZE.searchItems,
          (resolvedPage - 1) * PAGE_SIZE.searchItems,
        );
  return {
    query: filters.q,
    tools: toolRows,
    toolTotal,
    posts: postResult.posts,
    postTotal: postResult.total,
    items,
    itemTotal,
    page: resolvedPage,
  };
}

export async function listFeaturedTools(limit = 4): Promise<ToolListItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CONTENT_TAG);
  return getDatabase()
    .select(toolListColumns)
    .from(tools)
    .where(and(publishedTool, eq(tools.featured, true)))
    .orderBy(starsFirst, asc(tools.name))
    .limit(limit);
}

export async function listLatestItems(limit = 6): Promise<FeedItemListItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FEED_TAG);
  return getDatabase()
    .select(feedListColumns)
    .from(feedItems)
    .innerJoin(sources, eq(sources.id, feedItems.sourceId))
    .where(approvedItem)
    .orderBy(...newestFirst)
    .limit(limit);
}

export async function getSiteCounts(): Promise<{ tools: number; items: number }> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CONTENT_TAG, FEED_TAG);
  const db = getDatabase();
  const [toolCounts, itemCounts] = await Promise.all([
    db.select({ total: count() }).from(tools).where(publishedTool),
    db.select({ total: count() }).from(feedItems).where(approvedItem),
  ]);
  return {
    tools: toolCounts[0]?.total ?? 0,
    items: itemCounts[0]?.total ?? 0,
  };
}

export async function listToolSlugs(): Promise<Array<{ slug: string; updatedAt: Date }>> {
  "use cache";
  cacheLife("hours");
  cacheTag(CONTENT_TAG);
  return getDatabase()
    .select({ slug: tools.slug, updatedAt: tools.updatedAt })
    .from(tools)
    .where(publishedTool)
    .orderBy(desc(tools.featured), starsFirst, verifiedFirst, asc(tools.slug));
}

export async function getRssItems(limit = RSS_LIMIT): Promise<FeedItemListItem[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(FEED_TAG);
  return getDatabase()
    .select(feedListColumns)
    .from(feedItems)
    .innerJoin(sources, eq(sources.id, feedItems.sourceId))
    .where(approvedItem)
    .orderBy(...newestFirst)
    .limit(limit);
}
