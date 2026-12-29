import { and, asc, count, desc, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { feedItems, sources, tools, type Database } from "@/db";
import type { ToolFilters } from "@/modules/content/filters";
import type { SourceTrust } from "@/modules/content/contracts";
import { matchesQuery, relevanceScore, type ParsedQuery } from "./relevance";

type ToolListIdentityKey = "slug" | "name" | "tagline" | "category";
type ToolListClassificationKey = "platforms" | "license" | "isOpenSource" | "pricing";
type ToolListCatalogStateKey = "hardware" | "stars" | "featured" | "verifiedAt";
type ToolListKey = ToolListIdentityKey | ToolListClassificationKey | ToolListCatalogStateKey;

export type ToolListItem = Pick<typeof tools.$inferSelect, ToolListKey>;

type FeedItemIdentityKey = "id" | "sourceId" | "url" | "title";
type FeedItemLocalizationKey = "titleZh" | "excerpt" | "summaryZh" | "author";
type FeedItemClassificationKey = "publishedAt" | "itemType" | "score" | "isFeatured";
type FeedItemListKey = FeedItemIdentityKey | FeedItemLocalizationKey | FeedItemClassificationKey;

export type FeedItemListItem = Pick<typeof feedItems.$inferSelect, FeedItemListKey> & {
  sourceName: string;
  sourceTrust: SourceTrust;
};

export const publishedTool = eq(tools.published, true);
export const approvedItem = eq(feedItems.status, "approved");
export const starsFirst = sql`${tools.stars} desc nulls last`;
export const verifiedFirst = sql`${tools.verifiedAt} desc nulls last`;
export const newestFirst = [sql`${feedItems.publishedAt} desc nulls last`, desc(feedItems.id)] as const;

export const toolListColumns = {
  slug: tools.slug,
  name: tools.name,
  tagline: tools.tagline,
  category: tools.category,
  platforms: tools.platforms,
  license: tools.license,
  isOpenSource: tools.isOpenSource,
  pricing: tools.pricing,
  hardware: tools.hardware,
  stars: tools.stars,
  featured: tools.featured,
  verifiedAt: tools.verifiedAt,
};

export const feedListColumns = {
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
};

export const contains = (column: SQLWrapper, value: string) => sql`${column} @> ${JSON.stringify([value])}::jsonb`;

const namedTools = alias(tools, "named");
type ToolsTable = typeof tools | typeof namedTools;

const ASCII_ALNUM = /^[a-z0-9]+$/;
const EMPTY_TOOL_FILTERS: ToolFilters = { q: "", sort: "recommended", page: 1 };

function toolFilterConditions(filters: ToolFilters, table: ToolsTable = tools): SQL[] {
  const conditions: SQL[] = [eq(table.published, true)];
  if (filters.category) conditions.push(eq(table.category, filters.category));
  if (filters.platform) conditions.push(contains(table.platforms, filters.platform));
  if (filters.pricing) conditions.push(eq(table.pricing, filters.pricing));
  if (filters.hardware) conditions.push(eq(table.hardware, filters.hardware));
  if (filters.open) conditions.push(eq(table.isOpenSource, filters.open === "true"));
  return conditions;
}

function exactToolMatch(table: ToolsTable, raw: string): SQL {
  return sql`(btrim(regexp_replace(lower(normalize(${table.name}, NFKC)), '\\s+', ' ', 'g')) = ${raw} or ${table.slug} = ${raw})`;
}

function nameTokenMatch(table: ToolsTable, token: string): SQL {
  if (ASCII_ALNUM.test(token)) {
    return sql`(${token} = any(regexp_split_to_array(lower(normalize(${table.name}, NFKC)), '[^a-z0-9]+')) or ${token} = any(string_to_array(${table.slug}, '-')))`;
  }
  return sql`strpos(lower(normalize(${table.name}, NFKC)), ${token}) > 0`;
}

function nameFamilyMatch(table: ToolsTable, query: ParsedQuery): SQL {
  const groupMatches = query.groups.map((group) => {
    const tokenMatches = group.map((token) => nameTokenMatch(table, token));
    const firstToken = tokenMatches[0];
    if (tokenMatches.length === 1 && firstToken) return firstToken;
    return sql`(${sql.join(tokenMatches, sql` or `)})`;
  });
  const firstGroup = groupMatches[0];
  const allGroupsMatch =
    groupMatches.length === 1 && firstGroup
      ? firstGroup
      : sql`(${sql.join(groupMatches, sql` and `)})`;
  return sql`(${exactToolMatch(table, query.raw)} or ${allGroupsMatch})`;
}

function toolSearchCondition(filters: ToolFilters, query: ParsedQuery): SQL {
  const scopedExact = and(...toolFilterConditions(filters, namedTools), exactToolMatch(namedTools, query.raw));
  const hasExactInScope = sql`exists (select 1 from tools named where ${scopedExact})`;
  return sql`((${hasExactInScope} and ${nameFamilyMatch(tools, query)}) or (not ${hasExactInScope} and ${matchesQuery(tools.searchVector, query.tsquery)}))`;
}

export function toolWhere(filters: ToolFilters, query: ParsedQuery | null): SQL | undefined {
  const conditions = toolFilterConditions(filters, tools);
  if (query) conditions.push(toolSearchCondition(filters, query));
  return and(...conditions);
}

export function toolOrder(sort: ToolFilters["sort"], query: ParsedQuery | null) {
  if (query) {
    return [
      desc(exactToolMatch(tools, query.raw)),
      desc(relevanceScore(tools.searchVector, tools.searchTitleVector, query.tokens)),
      starsFirst,
      asc(tools.slug),
    ];
  }
  switch (sort) {
    case "popular":
      return [starsFirst, asc(tools.slug)];
    case "newest":
      return [verifiedFirst, starsFirst, asc(tools.slug)];
    default:
      return [desc(tools.featured), starsFirst, verifiedFirst, asc(tools.slug)];
  }
}

export async function listToolsPage(
  db: Database,
  filters: ToolFilters,
  query: ParsedQuery | null,
  limit: number,
  offset: number,
): Promise<{ items: ToolListItem[]; total: number }> {
  if (filters.q?.trim() && !query) return { items: [], total: 0 };
  const where = toolWhere(filters, query);
  const [items, totals] = await Promise.all([
    db.select(toolListColumns).from(tools).where(where).orderBy(...toolOrder(filters.sort, query)).limit(limit).offset(offset),
    db.select({ total: count() }).from(tools).where(where),
  ]);
  return { items, total: totals[0]?.total ?? 0 };
}

export async function searchTools(db: Database, query: ParsedQuery, limit: number): Promise<ToolListItem[]> {
  return db
    .select(toolListColumns)
    .from(tools)
    .where(toolWhere(EMPTY_TOOL_FILTERS, query))
    .orderBy(...toolOrder("recommended", query))
    .limit(limit);
}

export async function countSearchTools(db: Database, query: ParsedQuery): Promise<number> {
  const rows = await db
    .select({ total: count() })
    .from(tools)
    .where(toolWhere(EMPTY_TOOL_FILTERS, query));
  return rows[0]?.total ?? 0;
}

export async function listToolFeedLatest(
  db: Database,
  query: ParsedQuery,
  limit: number,
): Promise<FeedItemListItem[]> {
  return db
    .select(feedListColumns)
    .from(feedItems)
    .innerJoin(sources, eq(sources.id, feedItems.sourceId))
    .where(and(approvedItem, matchesQuery(feedItems.searchVector, query.tsquery)))
    .orderBy(...newestFirst)
    .limit(limit);
}

export async function searchFeedItems(
  db: Database,
  query: ParsedQuery,
  limit: number,
  offset: number,
): Promise<FeedItemListItem[]> {
  return db
    .select(feedListColumns)
    .from(feedItems)
    .innerJoin(sources, eq(sources.id, feedItems.sourceId))
    .where(and(approvedItem, matchesQuery(feedItems.searchVector, query.tsquery)))
    .orderBy(desc(relevanceScore(feedItems.searchVector, feedItems.searchTitleVector, query.tokens)), ...newestFirst)
    .limit(limit)
    .offset(offset);
}

export async function countSearchFeedItems(db: Database, query: ParsedQuery): Promise<number> {
  const rows = await db
    .select({ total: count() })
    .from(feedItems)
    .where(and(approvedItem, matchesQuery(feedItems.searchVector, query.tsquery)));
  return rows[0]?.total ?? 0;
}
