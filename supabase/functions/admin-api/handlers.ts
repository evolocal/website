import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { handleCatalogAction, type HandlerResponse } from "./handlers-catalog.ts";
import { handleFeedbackAction } from "./handlers-feedback.ts";
import {
  FEED_ITEM_STATUSES,
  FEED_ITEM_TYPES,
  SUBMISSION_STATUSES,
  USER_TRUST_LEVELS,
  canonicalizeUrl,
  executeMutationReturningCount,
  sha1Hex,
  toSearchField,
  validateFeedItemEdit,
} from "./helpers.ts";
import { isWorkflowDispatchConfigured, triggerGitHubWorkflow } from "./workflows.ts";

export interface VerifiedAdmin {
  userId: string;
  githubId: string;
  githubLogin: string;
  displayName: string;
  avatarUrl: string;
}

const MAX_BULK_IDS = 200;

const ok = (body: Record<string, unknown>, status = 200): HandlerResponse => ({ status, body });
const fail = (error: string, status = 400, extra?: Record<string, unknown>): HandlerResponse => ({
  status,
  body: { error, ...(extra ?? {}) },
});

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readEnv(key: string): string | undefined {
  const value = Deno.env.get(key);
  return typeof value === "string" ? value : undefined;
}

function readWorkflowEnv() {
  return {
    GITHUB_DEPLOY_TOKEN: readEnv("GITHUB_DEPLOY_TOKEN"),
    GITHUB_DEPLOY_REPO: readEnv("GITHUB_DEPLOY_REPO"),
    GITHUB_DEPLOY_WORKFLOW: readEnv("GITHUB_DEPLOY_WORKFLOW"),
    GITHUB_INGEST_WORKFLOW: readEnv("GITHUB_INGEST_WORKFLOW"),
    GITHUB_DEPLOY_REF: readEnv("GITHUB_DEPLOY_REF"),
  };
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

export async function dispatchAdminAction(
  db: SupabaseClient,
  admin: VerifiedAdmin,
  action: string,
  payload: Record<string, unknown>,
): Promise<HandlerResponse> {
  const workflowEnv = readWorkflowEnv();
  const workflowConfigured = isWorkflowDispatchConfigured(workflowEnv);

  if (action === "me") {
    return ok({ admin, workflowConfigured });
  }

  const catalogResult = await handleCatalogAction(db, action, payload);
  if (catalogResult !== null) return catalogResult;

  const feedbackResult = await handleFeedbackAction(db, admin, action, payload, {
    GITHUB_ISSUES_TOKEN: Deno.env.get("GITHUB_ISSUES_TOKEN") ?? undefined,
    SITE_URL: Deno.env.get("SITE_URL") ?? undefined,
  });
  if (feedbackResult !== null) return feedbackResult;

  switch (action) {
    case "dashboard.get": {
      const [queueCountsRes, pendingRes, benchmarkCountsRes, feedbackCountsRes, runsRes] = await Promise.all([
        db.rpc("admin_queue_counts"),
        db.rpc("admin_list_queue_items", { p_status: "pending", p_page: 1, p_page_size: 8 }),
        db.rpc("admin_benchmark_counts"),
        db.rpc("admin_feedback_counts"),
        db.from("ingest_runs").select("*").order("id", { ascending: false }).limit(1),
      ]);
      if (queueCountsRes.error) return fail(queueCountsRes.error.message, 500);
      if (pendingRes.error) return fail(pendingRes.error.message, 500);
      if (benchmarkCountsRes.error) return fail(benchmarkCountsRes.error.message, 500);
      if (feedbackCountsRes.error) return fail(feedbackCountsRes.error.message, 500);
      if (runsRes.error) return fail(runsRes.error.message, 500);

      const pendingItems =
        isRecord(pendingRes.data) && Array.isArray(pendingRes.data.items) ? pendingRes.data.items : [];
      return ok({
        queueCounts: queueCountsRes.data ?? { pending: 0, approved: 0, rejected: 0, archived: 0 },
        benchmarkCounts: benchmarkCountsRes.data ?? { pending: 0, approved: 0, rejected: 0, withdrawn: 0 },
        feedbackCounts: feedbackCountsRes.data ?? { open: 0, investigating: 0, resolved: 0, closed: 0 },
        pendingPreview: pendingItems,
        latestRun: runsRes.data?.[0] ?? null,
        workflowConfigured,
      });
    }

    case "queue.list": {
      const rawStatus = typeof payload.status === "string" ? payload.status : "pending";
      const status = FEED_ITEM_STATUSES.has(rawStatus) ? rawStatus : "pending";
      const page = Math.max(1, parsePosInt(payload.page) ?? 1);
      const sourceId = parsePosInt(payload.sourceId);
      const rawType = typeof payload.itemType === "string" ? payload.itemType : "";
      const itemType = FEED_ITEM_TYPES.has(rawType) ? rawType : null;
      const q = typeof payload.q === "string" && payload.q.trim() ? payload.q.trim() : null;

      const [listRes, countsRes, sourcesRes] = await Promise.all([
        db.rpc("admin_list_queue_items", {
          p_status: status,
          p_page: page,
          p_page_size: 20,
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
      return ok({
        items: Array.isArray(listRecord.items) ? listRecord.items : [],
        total: Number(listRecord.total ?? 0),
        page,
        pageSize: 20,
        counts: countsRes.data ?? { pending: 0, approved: 0, rejected: 0, archived: 0 },
        sources: sourcesRes.data ?? [],
        workflowConfigured,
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
      const parsedIds = parseIdList(payload.ids, "请先选择要操作的条目。");
      if (!parsedIds.ok) return fail(parsedIds.error, 400);
      const status = typeof payload.status === "string" ? payload.status : "";
      if (!FEED_ITEM_STATUSES.has(status)) return fail("状态不合法。", 400);

      const { updatedCount, error: err } = await applyFeedStatus(db, parsedIds.ids, status);
      if (err) return fail(err, 500);
      if (updatedCount === 0) return fail("未找到可更新的条目。", 404);
      const verb = status === "approved" ? "通过" : status === "rejected" ? "拒绝" : status === "archived" ? "归档" : "更新";
      return ok({ message: `已${verb} ${updatedCount} 条。`, updatedCount });
    }

    case "queue.approveAndDeploy": {
      const parsedIds = parseIdList(payload.ids, "请先勾选要通过并发布的条目。");
      if (!parsedIds.ok) return fail(parsedIds.error, 400);
      const { updatedCount, error: err } = await applyFeedStatus(db, parsedIds.ids, "approved");
      if (err) return fail(err, 500);
      if (updatedCount === 0) return fail("未找到可发布的条目，未触发线上发布。", 404);

      const deploy = await triggerGitHubWorkflow("deploy", workflowEnv);
      if (!deploy.ok) {
        return fail(`已通过 ${updatedCount} 条，但触发线上发布失败：${deploy.message}`, 502);
      }
      return ok({ message: `已通过 ${updatedCount} 条。${deploy.message}`, updatedCount });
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

    case "benchmarks.list": {
      const rawStatus = typeof payload.status === "string" ? payload.status : "pending";
      const status = SUBMISSION_STATUSES.has(rawStatus) ? rawStatus : "pending";
      const [countsRes, itemsRes] = await Promise.all([
        db.rpc("admin_benchmark_counts"),
        db.rpc("admin_list_benchmark_submissions", { p_status: status, p_limit: 100 }),
      ]);
      if (countsRes.error) return fail(countsRes.error.message, 500);
      if (itemsRes.error) return fail(itemsRes.error.message, 500);
      return ok({
        counts: countsRes.data ?? { pending: 0, approved: 0, rejected: 0, withdrawn: 0 },
        items: Array.isArray(itemsRes.data) ? itemsRes.data : [],
      });
    }

    case "benchmarks.approve": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的测评记录 ID", 400);
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("benchmark_submissions")
        .update({ status: "approved", reject_reason: null, reviewed_at: now, updated_at: now })
        .eq("id", id)
        .in("status", ["pending", "rejected"])
        .select("id");
      if (error) return fail(error.message, 500);
      if (!data || data.length === 0) {
        return fail("该记录状态已变更（可能已被提交者撤回或已处理），请刷新。", 409);
      }
      return ok({ message: "已通过。" });
    }

    case "benchmarks.reject": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的测评记录 ID", 400);
      const reason = typeof payload.reason === "string" ? payload.reason.trim().slice(0, 280) : "";
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("benchmark_submissions")
        .update({
          status: "rejected",
          reject_reason: reason || "未通过核实",
          reviewed_at: now,
          updated_at: now,
        })
        .eq("id", id)
        .in("status", ["pending", "approved"])
        .select("id");
      if (error) return fail(error.message, 500);
      if (!data || data.length === 0) {
        return fail("该记录状态已变更（可能已被提交者撤回或已处理），请刷新。", 409);
      }
      return ok({ message: "已拒绝。" });
    }

    case "benchmarks.setTrustLevel": {
      const userId = typeof payload.userId === "string" ? payload.userId.trim() : "";
      const trustLevel = typeof payload.trustLevel === "string" ? payload.trustLevel : "";
      if (!userId) return fail("无效的用户 ID", 400);
      if (!USER_TRUST_LEVELS.has(trustLevel)) return fail("信任等级不合法", 400);
      const { count, error } = await executeMutationReturningCount(
        db
          .from("user_profiles")
          .update({ trust_level: trustLevel, updated_at: new Date().toISOString() })
          .eq("user_id", userId),
        "user_id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("用户不存在", 404);
      return ok({ message: "已更新用户信任等级。" });
    }

    case "runs.list": {
      const limit = Math.min(Math.max(parsePosInt(payload.limit) ?? 40, 1), 100);
      const { data, error } = await db
        .from("ingest_runs")
        .select("*")
        .order("id", { ascending: false })
        .limit(limit);
      if (error) return fail(error.message, 500);
      return ok({ items: data ?? [], workflowConfigured });
    }

    case "workflows.triggerDeploy": {
      const result = await triggerGitHubWorkflow("deploy", workflowEnv);
      if (!result.ok) return fail(result.message, 502);
      return ok({ message: result.message });
    }

    case "workflows.triggerIngest": {
      if (payload.forceDeploy !== undefined && typeof payload.forceDeploy !== "boolean") {
        return fail("forceDeploy 必须为布尔值。", 400);
      }
      const forceDeploy = payload.forceDeploy === true;
      const result = await triggerGitHubWorkflow("ingest", workflowEnv, { forceDeploy });
      if (!result.ok) return fail(result.message, 502);
      return ok({ message: result.message });
    }

    case "admins.list": {
      const { data, error } = await db
        .from("admin_github_accounts")
        .select("id, github_id, github_login, enabled, note, created_at, updated_at")
        .order("id", { ascending: true });
      if (error) return fail(error.message, 500);
      return ok({ items: data ?? [] });
    }

    case "admins.add": {
      const rawLogin = typeof payload.githubLogin === "string" ? payload.githubLogin.trim().replace(/^@/, "") : "";
      const rawId = typeof payload.githubId === "string" ? payload.githubId.trim() : "";
      const note = typeof payload.note === "string" ? payload.note.trim().slice(0, 280) : "";

      if (!rawLogin && !rawId) return fail("请填写 GitHub 用户名或数字 ID。", 400);

      let githubId = rawId;
      let githubLogin = rawLogin;
      if (!githubId) {
        if (!/^[A-Za-z0-9-]{1,39}$/.test(rawLogin)) {
          return fail("GitHub 用户名格式不合法。", 400);
        }
        const ghRes = await fetch(`https://api.github.com/users/${encodeURIComponent(rawLogin)}`, {
          headers: { accept: "application/vnd.github+json", "user-agent": "local-ai-admin" },
          signal: AbortSignal.timeout(10_000),
        });
        if (!ghRes.ok) {
          return fail(`未找到 GitHub 用户 @${rawLogin}（HTTP ${ghRes.status}）。`, 404);
        }
        const rawGhUser: unknown = await ghRes.json();
        if (
          !isRecord(rawGhUser) ||
          typeof rawGhUser.id !== "number" ||
          !rawGhUser.id ||
          typeof rawGhUser.login !== "string" ||
          !rawGhUser.login
        ) {
          return fail("无法解析 GitHub 用户 ID。", 502);
        }
        githubId = String(rawGhUser.id);
        githubLogin = rawGhUser.login;
      } else if (!/^\d+$/.test(githubId)) {
        return fail("GitHub ID 必须为纯数字。", 400);
      }

      const now = new Date().toISOString();
      const { data, error } = await db
        .from("admin_github_accounts")
        .upsert(
          {
            github_id: githubId,
            github_login: githubLogin || githubId,
            enabled: true,
            note,
            updated_at: now,
          },
          { onConflict: "github_id" },
        )
        .select("id, github_id, github_login, enabled, note, created_at, updated_at")
        .single();
      if (error) return fail(error.message, 500);
      return ok({ item: data, message: `已授权管理员 @${data.github_login}（ID ${data.github_id}）。` }, 201);
    }

    case "admins.toggle": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的管理员记录 ID", 400);
      if (typeof payload.enabled !== "boolean") return fail("enabled 必须为布尔值。", 400);
      const enabled = payload.enabled;
      const { data: target, error: readErr } = await db
        .from("admin_github_accounts")
        .select("id, github_id")
        .eq("id", id)
        .maybeSingle();
      if (readErr) return fail(readErr.message, 500);
      if (!target) return fail("管理员记录不存在", 404);
      if (!enabled && target.github_id === admin.githubId) {
        return fail("不能停用当前正在使用的管理员账号。", 400);
      }
      const { count, error } = await executeMutationReturningCount(
        db
          .from("admin_github_accounts")
          .update({ enabled, updated_at: new Date().toISOString() })
          .eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("管理员记录不存在", 404);
      return ok({ enabled });
    }

    default:
      return fail(`未知操作：${action}`, 400);
  }
}
