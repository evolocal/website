import type { BlogPostSummary } from "@/modules/blog/parse";
import { PAGE_SIZE, SEARCH_LIMITS } from "@/modules/content/contracts";
import type { FeedFilters, SearchFilters, ToolFilters } from "@/modules/content/filters";
import type { FeedItemListItem, SearchResults, ToolListItem } from "@/modules/content/queries";
import { MAX_QUERY_TOKENS, normalizeQueryText, queryTokenGroups, tokenize } from "@/modules/search/tokenize";

import {
  toBlogPostSummary,
  toFeedListItem,
  toToolListItem,
  type StaticBlogRecord,
  type StaticFeedRecord,
  type StaticToolRecord,
} from "./types";

export const STATIC_PAGE_SIZE = PAGE_SIZE;

export function parseClientTokens(query: string): string[] {
  return [...new Set(tokenize(query))].slice(0, MAX_QUERY_TOKENS);
}

function splitField(field: string): string[] {
  return field ? field.split(" ") : [];
}

// 与服务端一致：组内任一词命中即可，组间必须全部命中。
export function scoreStaticRecord(
  record: { searchTitle: string; searchBody: string },
  queryGroups: string[][],
): number {
  if (queryGroups.length === 0) return 0;
  const titleWords = splitField(record.searchTitle);
  const bodyWords = splitField(record.searchBody);

  let titleHits = 0;
  let anyHits = 0;
  for (const group of queryGroups) {
    let groupTitleHits = 0;
    let groupAnyHits = 0;
    for (const token of group) {
      if (titleWords.some((word) => word.startsWith(token))) {
        groupTitleHits += 1;
        groupAnyHits += 1;
        continue;
      }
      if (bodyWords.some((word) => word.startsWith(token))) {
        groupAnyHits += 1;
      }
    }
    if (groupAnyHits === 0) return 0;
    titleHits += groupTitleHits;
    anyHits += groupAnyHits;
  }
  return titleHits * 2 + anyHits;
}

function isExactName(tool: { name: string; slug: string }, raw: string): boolean {
  return tool.name.toLowerCase() === raw || tool.slug === raw;
}

// 查询词恰好等于某个工具的名称或 slug 时只保留该工具，与服务端 exactNameOnly 保持一致。
function narrowsToExactName(
  tools: readonly { name: string; slug: string }[],
  raw: string,
): boolean {
  return raw.length > 0 && tools.some((tool) => isExactName(tool, raw));
}

function compareNullableNumberDesc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function compareIsoDateDesc(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return b.localeCompare(a);
}

export function queryStaticTools(
  allTools: readonly StaticToolRecord[],
  filters: ToolFilters,
  pageSize: number = STATIC_PAGE_SIZE.tools,
): { items: ToolListItem[]; total: number } {
  const groups = queryTokenGroups(filters.q);
  const exactOnly = narrowsToExactName(allTools, normalizeQueryText(filters.q));

  const matched: Array<{ record: StaticToolRecord; score: number }> = [];
  for (const tool of allTools) {
    if (filters.category && tool.category !== filters.category) continue;
    if (filters.platform && !tool.platforms.includes(filters.platform)) continue;
    if (filters.pricing && tool.pricing !== filters.pricing) continue;
    if (filters.hardware && tool.hardware !== filters.hardware) continue;
    if (filters.open && tool.isOpenSource !== (filters.open === "true")) continue;
    if (filters.topic && !tool.topicSlugs.includes(filters.topic)) continue;

    let score = 0;
    if (groups.length > 0) {
      if (exactOnly && !isExactName(tool, normalizeQueryText(filters.q))) continue;
      score = scoreStaticRecord(tool, groups);
      if (score === 0) continue;
    }
    matched.push({ record: tool, score });
  }

  matched.sort((a, b) => {
    if (groups.length > 0) {
      if (b.score !== a.score) return b.score - a.score;
      return compareNullableNumberDesc(a.record.stars, b.record.stars) || a.record.slug.localeCompare(b.record.slug);
    }
    switch (filters.sort) {
      case "popular":
        return compareNullableNumberDesc(a.record.stars, b.record.stars) || a.record.slug.localeCompare(b.record.slug);
      case "newest":
        return (
          compareIsoDateDesc(a.record.verifiedAt, b.record.verifiedAt) ||
          compareNullableNumberDesc(a.record.stars, b.record.stars) ||
          a.record.slug.localeCompare(b.record.slug)
        );
      default:
        return (
          Number(b.record.featured) - Number(a.record.featured) ||
          compareNullableNumberDesc(a.record.stars, b.record.stars) ||
          compareIsoDateDesc(a.record.verifiedAt, b.record.verifiedAt) ||
          a.record.slug.localeCompare(b.record.slug)
        );
    }
  });

  const offset = (filters.page - 1) * pageSize;
  const pageItems = matched.slice(offset, offset + pageSize).map(({ record }) => toToolListItem(record));
  return { items: pageItems, total: matched.length };
}

export function queryStaticFeed(
  allItems: readonly StaticFeedRecord[],
  filters: FeedFilters,
  pageSize: number = STATIC_PAGE_SIZE.feed,
): { items: FeedItemListItem[]; total: number } {
  const matched = allItems.filter((item) => {
    if (filters.topic && !item.topicSlugs.includes(filters.topic)) return false;
    if (filters.source && item.sourceId !== filters.source) return false;
    if (filters.type && item.itemType !== filters.type) return false;
    return true;
  });

  matched.sort((a, b) => {
    if (filters.sort === "score" && b.score !== a.score) return b.score - a.score;
    return compareIsoDateDesc(a.publishedAt, b.publishedAt) || b.id - a.id;
  });

  const offset = (filters.page - 1) * pageSize;
  return {
    items: matched.slice(offset, offset + pageSize).map(toFeedListItem),
    total: matched.length,
  };
}

export function searchStaticSite(
  data: {
    tools: readonly StaticToolRecord[];
    posts?: readonly StaticBlogRecord[];
    feed: readonly StaticFeedRecord[];
  },
  filters: SearchFilters,
  pageSize: number = STATIC_PAGE_SIZE.searchItems,
): SearchResults {
  const groups = queryTokenGroups(filters.q);
  if (groups.length === 0) {
    return { query: filters.q, tools: [], posts: [], items: [], itemTotal: 0 };
  }
  const raw = normalizeQueryText(filters.q);
  const exactOnly = narrowsToExactName(data.tools, raw);

  const matchedTools: ToolListItem[] = data.tools
    .filter((record) => !exactOnly || isExactName(record, raw))
    .map((record) => ({ record, score: scoreStaticRecord(record, groups) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareNullableNumberDesc(a.record.stars, b.record.stars) ||
        a.record.slug.localeCompare(b.record.slug),
    )
    .slice(0, SEARCH_LIMITS.tools)
    .map(({ record }) => toToolListItem(record));

  const matchedPosts: BlogPostSummary[] = (data.posts ?? [])
    .map((record) => ({ record, score: scoreStaticRecord(record, groups) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareIsoDateDesc(a.record.publishedAt, b.record.publishedAt) ||
        a.record.slug.localeCompare(b.record.slug),
    )
    .slice(0, SEARCH_LIMITS.posts)
    .map(({ record }) => toBlogPostSummary(record));

  const matchedFeed = data.feed
    .map((record) => ({ record, score: scoreStaticRecord(record, groups) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareIsoDateDesc(a.record.publishedAt, b.record.publishedAt) ||
        b.record.id - a.record.id,
    );

  const offset = (filters.page - 1) * pageSize;
  const pageFeed = matchedFeed.slice(offset, offset + pageSize).map(({ record }) => toFeedListItem(record));

  return {
    query: filters.q,
    tools: matchedTools,
    posts: matchedPosts,
    items: pageFeed,
    itemTotal: matchedFeed.length,
  };
}
