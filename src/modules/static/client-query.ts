import type { BlogPostSummary } from "@/modules/blog/parse";
import { PAGE_SIZE, SEARCH_LIMITS } from "@/modules/content/contracts";
import type { FeedFilters, SearchFilters, ToolFilters } from "@/modules/content/filters";
import type { FeedItemListItem, SearchResults, ToolListItem } from "@/modules/content/queries";
import { MAX_QUERY_TOKENS, tokenize } from "@/modules/search/tokenize";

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

export function scoreStaticRecord(
  record: { searchTitle: string; searchBody: string },
  queryTokens: string[],
): number {
  if (queryTokens.length === 0) return 0;
  const titleWords = splitField(record.searchTitle);
  const bodyWords = splitField(record.searchBody);

  let titleHits = 0;
  let anyHits = 0;
  for (const token of queryTokens) {
    const inTitle = titleWords.some((word) => word.startsWith(token));
    if (inTitle) {
      titleHits += 1;
      anyHits += 1;
      continue;
    }
    if (bodyWords.some((word) => word.startsWith(token))) {
      anyHits += 1;
    }
  }
  if (anyHits === 0) return 0;
  return titleHits * 2 + anyHits;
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
  const tokens = parseClientTokens(filters.q);

  const matched: Array<{ record: StaticToolRecord; score: number }> = [];
  for (const tool of allTools) {
    if (filters.category && tool.category !== filters.category) continue;
    if (filters.platform && !tool.platforms.includes(filters.platform)) continue;
    if (filters.pricing && tool.pricing !== filters.pricing) continue;
    if (filters.hardware && tool.hardware !== filters.hardware) continue;
    if (filters.open && tool.isOpenSource !== (filters.open === "true")) continue;
    if (filters.topic && !tool.topicSlugs.includes(filters.topic)) continue;

    let score = 0;
    if (tokens.length > 0) {
      score = scoreStaticRecord(tool, tokens);
      if (score === 0) continue;
    }
    matched.push({ record: tool, score });
  }

  matched.sort((a, b) => {
    if (tokens.length > 0) {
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
  const tokens = parseClientTokens(filters.q);
  if (tokens.length === 0) {
    return { query: filters.q, tools: [], posts: [], items: [], itemTotal: 0 };
  }

  const matchedTools: ToolListItem[] = data.tools
    .map((record) => ({ record, score: scoreStaticRecord(record, tokens) }))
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
    .map((record) => ({ record, score: scoreStaticRecord(record, tokens) }))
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
    .map((record) => ({ record, score: scoreStaticRecord(record, tokens) }))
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
