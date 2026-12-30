import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import { handleCatalogAction, type HandlerResponse } from "./handlers-catalog.ts";
import { handleFeedbackAction } from "./handlers-feedback.ts";
import { handleQueueAction } from "./handlers-queue.ts";
import {
  SUBMISSION_STATUSES,
  USER_TRUST_LEVELS,
  executeMutationReturningCount,
} from "./helpers.ts";
import { isWorkflowDispatchConfigured, triggerGitHubWorkflow } from "./workflows.ts";

export interface VerifiedAdmin {
  userId: string;
  githubId: string;
  githubLogin: string;
  displayName: string;
  avatarUrl: string;
}

const DEFAULT_ADMIN_PAGE_SIZE = 25;
const MAX_ADMIN_PAGE_SIZE = 100;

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRangeOutOfBounds(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String(err.code ?? "") : "";
  const message = "message" in err ? String(err.message ?? "") : "";
  return code === "PGRST103" || /range not satisfiable/i.test(message);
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

async function enrichBenchmarkLaunchConfigs(
  db: SupabaseClient,
  rawItems: unknown[],
): Promise<{ items: unknown[]; error: string | null }> {
  const ids = rawItems
    .map((item) => (isRecord(item) && typeof item.id === "number" ? item.id : null))
    .filter((id): id is number => id !== null);
  if (ids.length === 0 || typeof db.from !== "function") {
    return { items: rawItems, error: null };
  }
  const cfgRes = await db
    .from("benchmark_submissions")
    .select("id, launch_config")
    .in("id", ids);
  if (cfgRes.error) {
    return { items: [], error: cfgRes.error.message || "Failed to load benchmark launch_config" };
  }
  if (!Array.isArray(cfgRes.data) || cfgRes.data.length === 0) {
    return { items: rawItems, error: null };
  }
  const cfgById = new Map<number, unknown>();
  for (const row of cfgRes.data) {
    if (isRecord(row) && typeof row.id === "number") {
      cfgById.set(row.id, row.launch_config ?? null);
    }
  }
  return {
    items: rawItems.map((item) =>
      isRecord(item) && typeof item.id === "number" && cfgById.has(item.id)
        ? { ...item, launch_config: cfgById.get(item.id) }
        : item,
    ),
    error: null,
  };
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

  const queueResult = await handleQueueAction(db, action, payload, {
    workflowConfigured,
    workflowEnv,
  });
  if (queueResult !== null) return queueResult;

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

    case "benchmarks.list": {
      const rawStatus = typeof payload.status === "string" ? payload.status : "pending";
      const status = SUBMISSION_STATUSES.has(rawStatus) ? rawStatus : "pending";
      const requestedPage = Math.max(1, parsePosInt(payload.page) ?? 1);
      const pageSize = Math.min(
        Math.max(parsePosInt(payload.pageSize) ?? DEFAULT_ADMIN_PAGE_SIZE, 1),
        MAX_ADMIN_PAGE_SIZE,
      );
      const rawSuite = typeof payload.suite === "string" ? payload.suite.trim().toLowerCase() : "";
      const suite = rawSuite && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(rawSuite) ? rawSuite : null;
      const q = typeof payload.q === "string" && payload.q.trim() ? payload.q.trim().slice(0, 120) : null;

      const [countsRes, pagedRes] = await Promise.all([
        db.rpc("admin_benchmark_counts"),
        db.rpc("admin_list_benchmark_submissions_paged", {
          p_status: status,
          p_page: requestedPage,
          p_page_size: pageSize,
          p_suite: suite,
          p_q: q,
        }),
      ]);
      if (countsRes.error) return fail(countsRes.error.message, 500);
      if (pagedRes.error) return fail(pagedRes.error.message, 500);

      const rec = isRecord(pagedRes.data) ? pagedRes.data : {};
      const rawItems = Array.isArray(rec.items) ? rec.items : [];
      const enriched = await enrichBenchmarkLaunchConfigs(db, rawItems);
      if (enriched.error) return fail(enriched.error, 500);
      const items = enriched.items;
      const total = Number(rec.total ?? items.length);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const rpcPage = parsePosInt(rec.page);
      const resolvedPage = rpcPage ? Math.min(rpcPage, totalPages) : Math.min(requestedPage, totalPages);
      return ok({
        counts: countsRes.data ?? { pending: 0, approved: 0, rejected: 0, withdrawn: 0 },
        items,
        total,
        page: resolvedPage,
        pageSize,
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
      const requestedPage = Math.max(1, parsePosInt(payload.page) ?? 1);
      const pageSize = Math.min(
        Math.max(parsePosInt(payload.pageSize) ?? parsePosInt(payload.limit) ?? DEFAULT_ADMIN_PAGE_SIZE, 1),
        MAX_ADMIN_PAGE_SIZE,
      );
      const from = (requestedPage - 1) * pageSize;
      const first = await db
        .from("ingest_runs")
        .select("*", { count: "exact" })
        .order("id", { ascending: false })
        .range(from, from + pageSize - 1);

      let data = first.data ?? [];
      let total = first.count ?? data.length;
      let resolvedPage = requestedPage;

      if (first.error && isRangeOutOfBounds(first.error)) {
        const probe = await db
          .from("ingest_runs")
          .select("id", { count: "exact" })
          .order("id", { ascending: false })
          .range(0, 0);
        if (probe.error && !isRangeOutOfBounds(probe.error)) {
          return fail(probe.error.message, 500);
        }
        total = probe.count ?? 0;
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        if (total > 0) {
          const retryFrom = (resolvedPage - 1) * pageSize;
          const retry = await db
            .from("ingest_runs")
            .select("*", { count: "exact" })
            .order("id", { ascending: false })
            .range(retryFrom, retryFrom + pageSize - 1);
          if (retry.error) return fail(retry.error.message, 500);
          data = retry.data ?? [];
          if (typeof retry.count === "number") total = retry.count;
        } else {
          data = [];
        }
      } else if (first.error) {
        return fail(first.error.message, 500);
      } else if (total > 0 && from >= total) {
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        const retryFrom = (resolvedPage - 1) * pageSize;
        const retry = await db
          .from("ingest_runs")
          .select("*", { count: "exact" })
          .order("id", { ascending: false })
          .range(retryFrom, retryFrom + pageSize - 1);
        if (retry.error) return fail(retry.error.message, 500);
        data = retry.data ?? [];
        if (typeof retry.count === "number") total = retry.count;
      } else if (total === 0) {
        resolvedPage = 1;
      }

      return ok({ items: data, total, page: resolvedPage, pageSize, workflowConfigured });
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
