import { and, asc, count, desc, eq, ilike, sql, type SQL } from "drizzle-orm";

import { feedItems, getDatabase, ingestRuns, sources, tools } from "@/db";
import type { FeedItemStatus, FeedItemType } from "@/modules/content/contracts";

export const ADMIN_PAGE_SIZE = 25;

export type AdminQueueItem = typeof feedItems.$inferSelect & { sourceName: string };

export async function getQueueCounts(): Promise<Record<FeedItemStatus, number>> {
  const rows = await getDatabase()
    .select({ status: feedItems.status, total: count() })
    .from(feedItems)
    .groupBy(feedItems.status);
  const counts: Record<FeedItemStatus, number> = { pending: 0, approved: 0, rejected: 0, archived: 0 };
  for (const row of rows) counts[row.status] = row.total;
  return counts;
}

export interface QueueParams {
  status: FeedItemStatus;
  page: number;
  sourceId?: number;
  itemType?: FeedItemType;
  q?: string;
}

export async function listQueueItems(params: QueueParams): Promise<{ items: AdminQueueItem[]; total: number }> {
  const conditions: SQL[] = [eq(feedItems.status, params.status)];
  if (params.sourceId) conditions.push(eq(feedItems.sourceId, params.sourceId));
  if (params.itemType) conditions.push(eq(feedItems.itemType, params.itemType));
  if (params.q) conditions.push(ilike(feedItems.title, `%${params.q.replace(/[%_\\]/g, "\\$&")}%`));
  const where = and(...conditions);
  const triagePriority = sql`case ${feedItems.raw}->'triage'->>'verdict'
    when 'approve' then 0
    when 'maybe' then 1
    when 'reject' then 3
    else 2
  end`;
  const order =
    params.status === "pending"
      ? [triagePriority, desc(feedItems.score), sql`${feedItems.publishedAt} desc nulls last`, desc(feedItems.id)]
      : [sql`${feedItems.decidedAt} desc nulls last`, desc(feedItems.id)];

  const [items, totals] = await Promise.all([
    getDatabase()
      .select({ item: feedItems, sourceName: sources.name })
      .from(feedItems)
      .innerJoin(sources, eq(sources.id, feedItems.sourceId))
      .where(where)
      .orderBy(...order)
      .limit(ADMIN_PAGE_SIZE)
      .offset((params.page - 1) * ADMIN_PAGE_SIZE),
    getDatabase().select({ total: count() }).from(feedItems).where(where),
  ]);
  return { items: items.map((row) => ({ ...row.item, sourceName: row.sourceName })), total: totals[0]?.total ?? 0 };
}

export async function getAdminTool(id: number) {
  const rows = await getDatabase().select().from(tools).where(eq(tools.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function listAdminTools(params: { page: number; category?: string; q?: string }) {
  const conditions: SQL[] = [];
  if (params.category) conditions.push(eq(tools.category, params.category));
  if (params.q) conditions.push(ilike(tools.name, `%${params.q.replace(/[%_\\]/g, "\\$&")}%`));
  const where = and(...conditions);
  const [items, totals] = await Promise.all([
    getDatabase()
      .select({
        id: tools.id,
        slug: tools.slug,
        name: tools.name,
        tagline: tools.tagline,
        category: tools.category,
        published: tools.published,
        featured: tools.featured,
        stars: tools.stars,
        verifiedAt: tools.verifiedAt,
        updatedAt: tools.updatedAt,
      })
      .from(tools)
      .where(where)
      .orderBy(desc(tools.featured), sql`${tools.stars} desc nulls last`, asc(tools.name), asc(tools.id))
      .limit(ADMIN_PAGE_SIZE)
      .offset((params.page - 1) * ADMIN_PAGE_SIZE),
    getDatabase().select({ total: count() }).from(tools).where(where),
  ]);
  return { items, total: totals[0]?.total ?? 0 };
}

export const listAdminSources = () => getDatabase().select().from(sources).orderBy(sources.id);

export const getAdminSource = async (id: number) => {
  const rows = await getDatabase().select().from(sources).where(eq(sources.id, id)).limit(1);
  return rows[0] ?? null;
};

export const listIngestRuns = (limit = 20) =>
  getDatabase().select().from(ingestRuns).orderBy(desc(ingestRuns.id)).limit(limit);

export async function getQueueItem(id: number): Promise<AdminQueueItem | null> {
  const rows = await getDatabase()
    .select({ item: feedItems, sourceName: sources.name })
    .from(feedItems)
    .innerJoin(sources, eq(sources.id, feedItems.sourceId))
    .where(eq(feedItems.id, id))
    .limit(1);
  const row = rows[0];
  return row ? { ...row.item, sourceName: row.sourceName } : null;
}

export async function getFeedItemCountsBySource(sourceId: number): Promise<{ total: number; approved: number }> {
  const rows = await getDatabase()
    .select({ status: feedItems.status, total: count() })
    .from(feedItems)
    .where(eq(feedItems.sourceId, sourceId))
    .groupBy(feedItems.status);
  let approved = 0;
  let total = 0;
  for (const row of rows) {
    total += row.total;
    if (row.status === "approved") approved = row.total;
  }
  return { total, approved };
}
