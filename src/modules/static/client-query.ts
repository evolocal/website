import type { BlogPostSummary } from "@/modules/blog/parse";
import { PAGE_SIZE, SEARCH_LIMITS } from "@/modules/content/contracts";
import type { FeedFilters, SearchFilters, ToolFilters } from "@/modules/content/filters";
import type { FeedItemListItem, SearchResults, ToolListItem } from "@/modules/content/queries";
import { normalizeQueryText, queryTokenGroups, tokenize } from "@/modules/search/tokenize";

import {
  toBlogPostSummary,
  toFeedListItem,
  toToolListItem,
  type StaticBlogRecord,
  type StaticFeedRecord,
  type StaticToolRecord,
} from "./types";

export const STATIC_PAGE_SIZE = PAGE_SIZE;

function splitField(field: string): string[] {
  return field ? field.split(" ") : [];
}

// 与服务端一致：组内任一词命中即可，组间必须全部命中；跨组共享的词只计分一次。
export function scoreStaticRecord(
  record: { searchTitle: string; searchBody: string },
  queryGroups: readonly string[][],
): number {
  if (queryGroups.length === 0) return 0;
  const titleWords = splitField(record.searchTitle);
  const bodyWords = splitField(record.searchBody);

  const matchedTitle = new Set<string>();
  const matchedAny = new Set<string>();
  for (const group of queryGroups) {
    let groupMatched = false;
    for (const token of group) {
      if (matchedTitle.has(token)) {
        groupMatched = true;
        continue;
      }
      if (titleWords.some((word) => word.startsWith(token))) {
        matchedTitle.add(token);
        matchedAny.add(token);
        groupMatched = true;
        continue;
      }
      if (matchedAny.has(token) || bodyWords.some((word) => word.startsWith(token))) {
        matchedAny.add(token);
        groupMatched = true;
      }
    }
    if (!groupMatched) return 0;
  }
  return matchedTitle.size * 2 + matchedAny.size;
}

function isExactName(tool: { name: string; slug: string }, raw: string): boolean {
  return raw.length > 0 && (normalizeQueryText(tool.name) === raw || tool.slug === raw);
}

function isNameFamilyMatch(
  tool: { name: string; slug: string },
  raw: string,
  groups: readonly string[][],
): boolean {
  if (isExactName(tool, raw)) return true;
  if (groups.length === 0) return false;
  const nameTokens = new Set([
    ...tokenize(tool.name),
    ...tool.slug.split("-").filter((part) => part.length >= 2),
  ]);
  return groups.every((group) => group.some((token) => nameTokens.has(token)));
}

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

function matchStaticTools(
  scopedTools: readonly StaticToolRecord[],
  raw: string,
  groups: readonly string[][],
): StaticToolRecord[] {
  const exactOnly = narrowsToExactName(scopedTools, raw);
  const matched: Array<{ record: StaticToolRecord; exact: boolean; score: number }> = [];
  for (const record of scopedTools) {
    if (exactOnly) {
      if (!isNameFamilyMatch(record, raw, groups)) continue;
      matched.push({ record, exact: isExactName(record, raw), score: scoreStaticRecord(record, groups) });
      continue;
    }
    const score = scoreStaticRecord(record, groups);
    if (score > 0) matched.push({ record, exact: false, score });
  }
  matched.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      b.score - a.score ||
      compareNullableNumberDesc(a.record.stars, b.record.stars) ||
      a.record.slug.localeCompare(b.record.slug),
  );
  return matched.map(({ record }) => record);
}

export function queryStaticTools(
  allTools: readonly StaticToolRecord[],
  filters: ToolFilters,
  pageSize: number = STATIC_PAGE_SIZE.tools,
): { items: ToolListItem[]; total: number } {
  const scopedTools = allTools.filter((tool) => {
    if (filters.category && tool.category !== filters.category) return false;
    if (filters.platform && !tool.platforms.includes(filters.platform)) return false;
    if (filters.pricing && tool.pricing !== filters.pricing) return false;
    if (filters.hardware && tool.hardware !== filters.hardware) return false;
    if (filters.open && tool.isOpenSource !== (filters.open === "true")) return false;
    return true;
  });

  const groups = queryTokenGroups(filters.q);
  const raw = normalizeQueryText(filters.q);

  const ordered =
    groups.length > 0
      ? matchStaticTools(scopedTools, raw, groups)
      : scopedTools.sort((a, b) => {
          switch (filters.sort) {
            case "popular":
              return compareNullableNumberDesc(a.stars, b.stars) || a.slug.localeCompare(b.slug);
            case "newest":
              return (
                compareIsoDateDesc(a.verifiedAt, b.verifiedAt) ||
                compareNullableNumberDesc(a.stars, b.stars) ||
                a.slug.localeCompare(b.slug)
              );
            default:
              return (
                Number(b.featured) - Number(a.featured) ||
                compareNullableNumberDesc(a.stars, b.stars) ||
                compareIsoDateDesc(a.verifiedAt, b.verifiedAt) ||
                a.slug.localeCompare(b.slug)
              );
          }
        });

  const offset = (filters.page - 1) * pageSize;
  const pageItems = ordered.slice(offset, offset + pageSize).map(toToolListItem);
  return { items: pageItems, total: ordered.length };
}

export function queryStaticFeed(
  allItems: readonly StaticFeedRecord[],
  filters: FeedFilters,
  pageSize: number = STATIC_PAGE_SIZE.feed,
): { items: FeedItemListItem[]; total: number } {
  const matched = allItems.filter((item) => {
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
  const matchedTools = matchStaticTools(data.tools, raw, groups)
    .slice(0, SEARCH_LIMITS.tools)
    .map(toToolListItem);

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
