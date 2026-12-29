import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import type { HandlerResponse } from "./handlers-catalog.ts";
import {
  FEED_ITEM_STATUSES,
  FEED_ITEM_TYPES,
  canonicalizeUrl,
  executeMutationReturningCount,
  sha1Hex,
  toSearchField,
  validateFeedItemEdit,
} from "./helpers.ts";
import { triggerGitHubWorkflow } from "./workflows.ts";

const DEFAULT_QUEUE_PAGE_SIZE = 25;
const MAX_QUEUE_PAGE_SIZE = 100;
const MAX_BULK_IDS = 200;

const ok = (body: Record<string, unknown>, status = 200): HandlerResponse => ({ status, body });
const fail = (error: string, status = 400, extra?: Record<string, unknown>): HandlerResponse => ({
  status,
  body: { error, ...(extra ?? {}) },
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parsePosInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function parseIdList(
  value: unknown,
  emptyError = "请先选择要操作的条目。",
): { ok: true; ids: number[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "条目 ID 列表不合法。" };
  const unique = new Set<number>();
  for (const item of value) {
    const id = parsePosInt(item);
    if (id === null) return { ok: false, error: "包含无效的条目 ID。" };
    unique.add(id);
    if (unique.size > MAX_BULK_IDS) {
      return { ok: false, error: `单次最多操作 ${MAX_BULK_IDS} 条。` };
    }
  }
  if (unique.size === 0) return { ok: false, error: emptyError };
  return { ok: true, ids: [...unique] };
}

interface ParsedSelectAll {
  status: string;
  sourceId: number | null;
  itemType: string | null;
  q: string | null;
  excludeIds: number[];
}

function parseSelectAll(
  value: unknown,
): { ok: true; filter: ParsedSelectAll } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "批量筛选参数不合法。" };
  const rawStatus = typeof value.status === "string" ? value.status : "pending";
  if (!FEED_ITEM_STATUSES.has(rawStatus)) return { ok: false, error: "来源状态不合法。" };
  const sourceId = parsePosInt(value.sourceId);
  const rawType = typeof value.itemType === "string" ? value.itemType : "";
  const itemType = FEED_ITEM_TYPES.has(rawType) ? rawType : null;
  const q = typeof value.q === "string" && value.q.trim() ? value.q.trim() : null;
  const excludeIds: number[] = [];
  if (value.excludeIds !== undefined) {
    if (!Array.isArray(value.excludeIds)) return { ok: false, error: "排除条目列表不合法。" };
    const seen = new Set<number>();
    for (const item of value.excludeIds) {
      const id = parsePosInt(item);
      if (id === null) return { ok: false, error: "包含无效的排除条目 ID。" };
      if (!seen.has(id)) {
        seen.add(id);
        excludeIds.push(id);
      }
      if (excludeIds.length > MAX_BULK_IDS) {
        return { ok: false, error: `单次最多排除 ${MAX_BULK_IDS} 条。` };
      }
    }
  }
  return { ok: true, filter: { status: rawStatus, sourceId, itemType, q, excludeIds } };
}

async function applyFeedStatus(
  db: SupabaseClient,
  ids: number[],
  status: string,
): Promise<{ updatedCount: number; error: string | null }> {
  const now = new Date().toISOString();
  const { count, error } = await executeMutationReturningCount(
    db
      .from("feed_items")
      .update({
        status,
        decided_at: status === "pending" ? null : now,
        approved_at: status === "approved" ? now : null,
        updated_at: now,
      })
      .in("id", ids),
    "id",
  );
  return { updatedCount: count, error: error ? error.message : null };
}

async function applyFeedStatusAllMatching(
  db: SupabaseClient,
  filter: ParsedSelectAll,
  targetStatus: string,
): Promise<{ updatedCount: number; error: string | null }> {
  const { data, error } = await db.rpc("admin_bulk_update_queue_items", {
    p_source_status: filter.status,
    p_target_status: targetStatus,
    p_source_id: filter.sourceId,
    p_item_type: filter.itemType,
    p_q: filter.q,
    p_exclude_ids: filter.excludeIds,
  });
  if (error) return { updatedCount: 0, error: error.message };
  const updatedCount = typeof data === "number" ? data : Number(data ?? 0);
  return { updatedCount: Number.isFinite(updatedCount) ? updatedCount : 0, error: null };
}

interface QueueWorkflowAuthEnv {
  GITHUB_DEPLOY_TOKEN?: string;
  GITHUB_DEPLOY_REPO?: string;
  GITHUB_DEPLOY_REF?: string;
}

interface QueueWorkflowNamesEnv {
  GITHUB_DEPLOY_WORKFLOW?: string;
  GITHUB_INGEST_WORKFLOW?: string;
}

export interface QueueWorkflowContext {
  workflowConfigured: boolean;
  workflowEnv: QueueWorkflowAuthEnv & QueueWorkflowNamesEnv;
}

export async function handleQueueAction(
  db: SupabaseClient,
  action: string,
  payload: Record<string, unknown>,
  ctx: QueueWorkflowContext,
): Promise<HandlerResponse | null> {
  switch (action) {
    case "queue.list": {
      const rawStatus = typeof payload.status === "string" ? payload.status : "pending";
      const status = FEED_ITEM_STATUSES.has(rawStatus) ? rawStatus : "pending";
      const requestedPage = Math.max(1, parsePosInt(payload.page) ?? 1);
      const pageSize = Math.min(
        Math.max(parsePosInt(payload.pageSize) ?? DEFAULT_QUEUE_PAGE_SIZE, 1),
        MAX_QUEUE_PAGE_SIZE,
      );
      const sourceId = parsePosInt(payload.sourceId);
      const rawType = typeof payload.itemType === "string" ? payload.itemType : "";
      const itemType = FEED_ITEM_TYPES.has(rawType) ? rawType : null;
      const q = typeof payload.q === "string" && payload.q.trim() ? payload.q.trim() : null;

      const [listRes, countsRes, sourcesRes] = await Promise.all([
        db.rpc("admin_list_queue_items", {
          p_status: status,
          p_page: requestedPage,
          p_page_size: pageSize,
          p_source_id: sourceId,
          p_item_type: itemType,
          p_q: q,
        }),
        db.rpc("admin_queue_counts"),
        db.from("sources").select("id, name").order("id", { ascending: true }),
      ]);
      if (listRes.error) return fail(listRes.error.message, 500);
      if (countsRes.error) return fail(countsRes.error.message, 500);
      if (sourcesRes.error) return fail(sourcesRes.error.message, 500);

      const listRecord = isRecord(listRes.data) ? listRes.data : {};
      const total = Number(listRecord.total ?? 0);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const rpcPage = parsePosInt(listRecord.page);
      const resolvedPage = rpcPage ? Math.min(rpcPage, totalPages) : Math.min(requestedPage, totalPages);
      return ok({
        items: Array.isArray(listRecord.items) ? listRecord.items : [],
        total,
        page: resolvedPage,
        pageSize,
        counts: countsRes.data ?? { pending: 0, approved: 0, rejected: 0, archived: 0 },
        sources: sourcesRes.data ?? [],
        workflowConfigured: ctx.workflowConfigured,
      });
    }

    case "queue.get": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的条目 ID", 400);
      const itemRes = await db.rpc("admin_get_queue_item", { p_id: id });
      if (itemRes.error) return fail(itemRes.error.message, 500);
      if (!itemRes.data) return fail("条目不存在", 404);
      return ok({ item: itemRes.data });
    }

    case "queue.setStatus": {
      const status = typeof payload.status === "string" ? payload.status : "";
      if (!FEED_ITEM_STATUSES.has(status)) return fail("状态不合法。", 400);

      let outcome: { updatedCount: number; error: string | null };
      if (payload.selectAll !== undefined) {
        const parsedFilter = parseSelectAll(payload.selectAll);
        if (!parsedFilter.ok) return fail(parsedFilter.error, 400);
        outcome = await applyFeedStatusAllMatching(db, parsedFilter.filter, status);
      } else {
        const parsedIds = parseIdList(payload.ids, "请先选择要操作的条目。");
        if (!parsedIds.ok) return fail(parsedIds.error, 400);
        outcome = await applyFeedStatus(db, parsedIds.ids, status);
      }

      if (outcome.error) return fail(outcome.error, 500);
      if (outcome.updatedCount === 0) return fail("未找到可更新的条目。", 404);
      const verb =
        status === "approved"
          ? "通过"
          : status === "rejected"
            ? "拒绝"
            : status === "archived"
              ? "归档"
              : "更新";
      return ok({ message: `已${verb} ${outcome.updatedCount} 条。`, updatedCount: outcome.updatedCount });
    }

    case "queue.approveAndDeploy": {
      let outcome: { updatedCount: number; error: string | null };
      if (payload.selectAll !== undefined) {
        const parsedFilter = parseSelectAll(payload.selectAll);
        if (!parsedFilter.ok) return fail(parsedFilter.error, 400);
        outcome = await applyFeedStatusAllMatching(db, parsedFilter.filter, "approved");
      } else {
        const parsedIds = parseIdList(payload.ids, "请先勾选要通过并发布的条目。");
        if (!parsedIds.ok) return fail(parsedIds.error, 400);
        outcome = await applyFeedStatus(db, parsedIds.ids, "approved");
      }

      if (outcome.error) return fail(outcome.error, 500);
      if (outcome.updatedCount === 0) return fail("未找到可发布的条目，未触发线上发布。", 404);

      const deploy = await triggerGitHubWorkflow("deploy", ctx.workflowEnv);
      if (!deploy.ok) {
        return fail(`已通过 ${outcome.updatedCount} 条，但触发线上发布失败：${deploy.message}`, 502);
      }
      return ok({ message: `已通过 ${outcome.updatedCount} 条。${deploy.message}`, updatedCount: outcome.updatedCount });
    }

    case "queue.update": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的条目 ID", 400);
      const parsed = validateFeedItemEdit(payload.data);
      if (!parsed.ok) return fail(parsed.error, 400, { fieldErrors: parsed.fieldErrors });
      const input = parsed.data;

      const { data: current, error: readErr } = await db
        .from("feed_items")
        .select("title, excerpt")
        .eq("id", id)
        .maybeSingle();
      if (readErr) return fail(readErr.message, 500);
      if (!current) return fail("这条内容不存在。", 404);

      const canonicalUrl = canonicalizeUrl(input.url);
      const dedupeKey = await sha1Hex(canonicalUrl);
      const { count, error } = await executeMutationReturningCount(
        db
          .from("feed_items")
          .update({
            title_zh: input.titleZh,
            summary_zh: input.summaryZh,
            url: input.url,
            canonical_url: canonicalUrl,
            dedupe_key: dedupeKey,
            item_type: input.itemType,
            is_featured: input.isFeatured,
            search_title: toSearchField(current.title, input.titleZh),
            search_body: toSearchField(current.excerpt, input.summaryZh),
            updated_at: new Date().toISOString(),
          })
          .eq("id", id),
        "id",
      );

      if (error) {
        if (error.code === "23505") {
          return fail("已经有另一条内容指向这个地址。", 409, {
            fieldErrors: { url: ["换一个地址，或者删掉那条重复的内容"] },
          });
        }
        return fail(error.message, 500);
      }
      if (count === 0) return fail("这条内容不存在。", 404);
      return ok({ message: "已保存。" });
    }

    case "queue.delete": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的条目 ID", 400);
      const { count, error } = await executeMutationReturningCount(
        db.from("feed_items").delete().eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("条目不存在", 404);
      return ok({ deleted: true });
    }

    default:
      return null;
  }
}
