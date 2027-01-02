import type { BlogPostSummary } from "@/modules/blog/parse";
import { PAGE_SIZE, SEARCH_LIMITS } from "@/modules/content/contracts";
import { clampPage, type FeedFilters, type SearchFilters, type ToolFilters } from "@/modules/content/filters";
import type { FeedItemListItem, SearchResults, ToolListItem } from "@/modules/content/queries";
import { normalizeQueryText, queryTokenGroups, scoreSearchRecord, tokenize } from "@/modules/search/tokenize";

import {
  toBlogPostSummary,
  toFeedListItem,
  toToolListItem,
  type StaticBlogRecord,
  type StaticFeedRecord,
  type StaticToolRecord,
} from "./types";

export const STATIC_PAGE_SIZE = PAGE_SIZE;

export function scoreStaticRecord(
  record: { searchTitle: string; searchBody: string },
  queryGroups: readonly string[][],
): number {
  return scoreSearchRecord(record, queryGroups);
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

function normalizePage(page: number): number {
  return Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1;
}

function compareIsoDateDesc(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  const validA = !Number.isNaN(msA);
  const validB = !Number.isNaN(msB);
  if (validA && validB) {
    return msB - msA;
  }
  if (validA) return -1;
  if (validB) return 1;
  return b.localeCompare(a);
}

function matchStaticTools(
  scopedTools: readonly StaticToolRecord[],
  raw: string,
  groups: readonly string[][],
  sort: ToolFilters["sort"] = "recommended",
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
  matched.sort((a, b) => {
    switch (sort) {
      case "popular":
        return (
          compareNullableNumberDesc(a.record.stars, b.record.stars) ||
          Number(b.exact) - Number(a.exact) ||
          b.score - a.score ||
          a.record.slug.localeCompare(b.record.slug)
        );
      case "newest":
        return (
          compareIsoDateDesc(a.record.verifiedAt, b.record.verifiedAt) ||
          Number(b.exact) - Number(a.exact) ||
          b.score - a.score ||
          compareNullableNumberDesc(a.record.stars, b.record.stars) ||
          a.record.slug.localeCompare(b.record.slug)
        );
      default:
        return (
          Number(b.exact) - Number(a.exact) ||
          b.score - a.score ||
          compareNullableNumberDesc(a.record.stars, b.record.stars) ||
          a.record.slug.localeCompare(b.record.slug)
        );
    }
  });
  return matched.map(({ record }) => record);
}

export function queryStaticTools(
  allTools: readonly StaticToolRecord[],
  filters: ToolFilters,
  pageSize: number = filters.pageSize ?? STATIC_PAGE_SIZE.tools,
): { items: ToolListItem[]; total: number; page: number; pageSize: number } {
  const scopedTools = allTools.filter((tool) => {
    if (filters.category && tool.category !== filters.category) return false;
    if (filters.platform && !tool.platforms.includes(filters.platform)) return false;
    if (filters.pricing && tool.pricing !== filters.pricing) return false;
    if (filters.hardware && tool.hardware !== filters.hardware) return false;
    if (filters.open && tool.isOpenSource !== (filters.open === "true")) return false;
    return true;
  });

  const trimmedQuery = filters.q?.trim() ?? "";
  const groups = queryTokenGroups(trimmedQuery);
  if (trimmedQuery.length > 0 && groups.length === 0) {
    return { items: [], total: 0, page: 1, pageSize };
  }
  const raw = normalizeQueryText(trimmedQuery);

  const ordered =
    groups.length > 0
      ? matchStaticTools(scopedTools, raw, groups, filters.sort)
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

  const resolvedPage = clampPage(normalizePage(filters.page), ordered.length, pageSize);
  const offset = (resolvedPage - 1) * pageSize;
  const pageItems = ordered.slice(offset, offset + pageSize).map(toToolListItem);
  return { items: pageItems, total: ordered.length, page: resolvedPage, pageSize };
}

export function queryStaticFeed(
  allItems: readonly StaticFeedRecord[],
  filters: FeedFilters,
  pageSize: number = filters.pageSize ?? STATIC_PAGE_SIZE.feed,
): { items: FeedItemListItem[]; total: number; page: number; pageSize: number; snapshotBefore?: number } {
  const matched = allItems.filter((item) => {
    if (filters.source && item.sourceId !== filters.source) return false;
    if (filters.type && item.itemType !== filters.type) return false;
    if (filters.before && item.id > filters.before) return false;
    return true;
  });

  matched.sort((a, b) => {
    if (filters.sort === "score" && b.score !== a.score) return b.score - a.score;
    return compareIsoDateDesc(a.publishedAt, b.publishedAt) || b.id - a.id;
  });

  let maxId: number | undefined;
  for (const item of matched) {
    if (maxId === undefined || item.id > maxId) maxId = item.id;
  }
  const resolvedPage = clampPage(normalizePage(filters.page), matched.length, pageSize);
  const offset = (resolvedPage - 1) * pageSize;
  const pageItems = matched.slice(offset, offset + pageSize).map(toFeedListItem);
  const snapshotBefore = filters.before ?? (filters.sort === "latest" ? maxId : undefined);
  return {
    items: pageItems,
    total: matched.length,
    page: resolvedPage,
    pageSize,
    snapshotBefore,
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
  const raw = normalizeQueryText(filters.q);
  const allMatchedTools = matchStaticTools(data.tools, raw, groups);
  const matchedTools = allMatchedTools
    .slice(0, SEARCH_LIMITS.tools)
    .map(toToolListItem);

  const allMatchedPosts = (data.posts ?? [])
    .map((record) => ({ record, score: scoreStaticRecord(record, groups) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareIsoDateDesc(a.record.publishedAt, b.record.publishedAt) ||
        a.record.slug.localeCompare(b.record.slug),
    );
  const matchedPosts: BlogPostSummary[] = allMatchedPosts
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

  const resolvedPage = clampPage(normalizePage(filters.page), matchedFeed.length, pageSize);
  const offset = (resolvedPage - 1) * pageSize;
  const pageFeed = matchedFeed.slice(offset, offset + pageSize).map(({ record }) => toFeedListItem(record));

  return {
    query: filters.q,
    tools: matchedTools,
    toolTotal: allMatchedTools.length,
    posts: matchedPosts,
    postTotal: allMatchedPosts.length,
    items: pageFeed,
    itemTotal: matchedFeed.length,
    page: resolvedPage,
  };
}
