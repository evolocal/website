import { createLogger, serializeError } from "../_shared/logger.ts";
import {
  ALLOWED_GITHUB_REPOS,
  DEFAULT_SITE_URL,
  buildGitHubIssueFallbackUrl,
  defaultLabelForCategory,
  formatGitHubIssueMarkdown,
  isAllowedGitHubRepo,
  issueTitleFor,
  parseGitHubIssueUrl,
  redactPrivateAttachmentUrls,
  type AllowedGitHubRepo,
  type FeedbackAttachment,
  type FeedbackAttachmentContentType,
  type FeedbackTicketRow,
  type HydratedFeedbackTicket,
  type ParsedGitHubIssueLink,
} from "./feedback-format.ts";

export {
  ALLOWED_GITHUB_REPOS,
  buildGitHubIssueFallbackUrl,
  formatGitHubIssueMarkdown,
  isAllowedGitHubRepo,
  parseGitHubIssueUrl,
  redactPrivateAttachmentUrls,
  type AllowedGitHubRepo,
  type FeedbackAttachment,
  type FeedbackAttachmentContentType,
  type FeedbackTicketRow,
  type HydratedFeedbackTicket,
  type ParsedGitHubIssueLink,
};

export interface FeedbackHandlerResponse { status: number; body: Record<string, unknown>; }
interface QueryResult<T = unknown> { data: T | null; error: { message: string } | null; }

interface FeedbackQueryChain extends PromiseLike<QueryResult<unknown[]>> {
  select(columns: string): FeedbackQueryChain;
  update(patch: Record<string, unknown>): FeedbackQueryChain;
  eq(column: string, value: unknown): FeedbackQueryChain;
  is?(column: string, value: unknown): FeedbackQueryChain;
  ilike(column: string, pattern: string): FeedbackQueryChain;
  or(filters: string): FeedbackQueryChain;
  in(column: string, values: unknown[]): PromiseLike<QueryResult<unknown[]>>;
  order(column: string, options: { ascending: boolean }): FeedbackQueryChain;
  limit(count: number): PromiseLike<QueryResult<unknown[]>>;
  maybeSingle(): PromiseLike<QueryResult<unknown>>;
  single(): PromiseLike<QueryResult<unknown>>;
}

interface SignedUrlItem { path: string | null; signedUrl: string | null; signedURL?: string | null; error?: string | null; }
export interface FeedbackStorageBucket {
  createSignedUrls(paths: string[], expiresIn: number): PromiseLike<QueryResult<SignedUrlItem[]>>;
}

export interface FeedbackDbClient {
  from(table: string): unknown;
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<QueryResult<unknown>>;
  storage?: { from(bucket: string): FeedbackStorageBucket };
}

export const FEEDBACK_STATUSES = new Set(["open", "investigating", "resolved", "closed"]);
export const FEEDBACK_SOURCES = new Set(["studio", "cli", "web"]);
export const FEEDBACK_CATEGORIES = new Set(["bug", "feature", "model_request", "other"]);

export interface FeedbackAdminContext { githubLogin: string; }
export interface FeedbackHandlerEnv { GITHUB_ISSUES_TOKEN?: string; SITE_URL?: string; }

export interface ValidFeedbackUpdate {
  id: number;
  status?: string;
  adminReply?: string;
  hasGitHubIssueUrl: boolean;
  githubIssue: ParsedGitHubIssueLink | null;
}

export type CreateGitHubIssueOutcome =
  | { ok: true; created: false; alreadyLinked: true; ticket: HydratedFeedbackTicket; message: string }
  | { ok: true; created: false; fallbackUrl: string; message: string }
  | { ok: true; created: true; issueRepo: AllowedGitHubRepo; issueNumber: number; issueUrl: string }
  | { ok: false; status: number; error: string };

const VALID_ATTACHMENT_TYPES = new Set<string>(["image/png", "image/jpeg", "image/webp"]);
const FEEDBACK_ATTACHMENTS_BUCKET = "feedback-attachments";
const SIGNED_URL_EXPIRES_IN = 3600;
const ISSUE_CLAIM_PREFIX = "pending:";
const ISSUE_CLAIM_TTL_MS = 60_000;

const logger = createLogger("edge:admin-api:feedback");
const inFlightIssueCreations = new Map<number, Promise<void>>();

function makeIssueClaimSentinel(nowMs = Date.now()): string {
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${ISSUE_CLAIM_PREFIX}${id}:${nowMs}`;
}

function parseIssueClaimTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== "string" || !value.startsWith(ISSUE_CLAIM_PREFIX)) return null;
  const lastColon = value.lastIndexOf(":");
  if (lastColon <= ISSUE_CLAIM_PREFIX.length) return null;
  const ts = Number(value.slice(lastColon + 1));
  return Number.isSafeInteger(ts) && ts > 0 ? ts : null;
}

function isFreshIssueClaim(value: string | null | undefined, nowMs = Date.now()): boolean {
  const ts = parseIssueClaimTimestamp(value);
  return ts !== null && nowMs - ts < ISSUE_CLAIM_TTL_MS;
}

const issueCreationInProgressResponse = (): FeedbackHandlerResponse => ({
  status: 409,
  body: { error: "该反馈正在创建 GitHub Issue，请稍后刷新核对。", conflict: true, inProgress: true },
});

async function withTicketIssueLock<T>(ticketId: number, fn: () => Promise<T>): Promise<T> {
  const prev = inFlightIssueCreations.get(ticketId) ?? Promise.resolve();
  let release!: () => void;
  const tail = prev.then(() => new Promise<void>((resolve) => { release = resolve; }));
  inFlightIssueCreations.set(ticketId, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (inFlightIssueCreations.get(ticketId) === tail) inFlightIssueCreations.delete(ticketId);
  }
}

const ok = (body: Record<string, unknown>, status = 200): FeedbackHandlerResponse => ({ status, body });
const fail = (error: string, status = 400): FeedbackHandlerResponse => ({ status, body: { error } });
const trimmedStr = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const ticketsTable = (db: FeedbackDbClient) => db.from("feedback_tickets") as FeedbackQueryChain;
const escapeIlike = (v: string): string => v.replace(/[\\%_]/g, "\\$&");
const quoteFilter = (v: string): string => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const codePointLength = (v: string): number => Array.from(v).length;

function parsePosInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseOptionalDim(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function normalizeAttachments(raw: unknown): FeedbackAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: FeedbackAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const path = trimmedStr(obj.path);
    const filename = trimmedStr(obj.filename);
    const contentType = typeof obj.content_type === "string" ? obj.content_type : "";
    const sizeBytes = typeof obj.size_bytes === "number" ? obj.size_bytes : NaN;
    const width = parseOptionalDim(obj.width);
    const height = parseOptionalDim(obj.height);
    if (!path || !filename || !VALID_ATTACHMENT_TYPES.has(contentType)) continue;
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || width === undefined || height === undefined) continue;
    out.push({ path, filename, content_type: contentType as FeedbackAttachmentContentType, size_bytes: sizeBytes, width, height });
    if (out.length >= 3) break;
  }
  return out;
}

export function validateFeedbackUpdate(
  payload: Record<string, unknown>,
): { ok: true; data: ValidFeedbackUpdate } | { ok: false; error: string } {
  const id = parsePosInt(payload.id);
  if (!id) return { ok: false, error: "无效的反馈 ID" };

  let status: string | undefined;
  if (payload.status !== undefined) {
    if (typeof payload.status !== "string" || !FEEDBACK_STATUSES.has(payload.status)) {
      return { ok: false, error: "反馈状态不合法" };
    }
    status = payload.status;
  }

  let adminReply: string | undefined;
  if (payload.adminReply !== undefined) {
    if (typeof payload.adminReply !== "string") return { ok: false, error: "管理员回复必须为文本" };
    const trimmed = payload.adminReply.replace(/\r\n?/g, "\n").trim();
    if (codePointLength(trimmed) > 2000) return { ok: false, error: "管理员回复不超过 2000 字" };
    adminReply = trimmed;
  }

  const hasGitHubIssueUrl = Object.prototype.hasOwnProperty.call(payload, "githubIssueUrl");
  let githubIssue: ParsedGitHubIssueLink | null = null;
  if (hasGitHubIssueUrl) {
    if (payload.githubIssueUrl !== null && typeof payload.githubIssueUrl !== "string") return { ok: false, error: "GitHub Issue 链接格式不合法" };
    const rawUrl = trimmedStr(payload.githubIssueUrl);
    if (rawUrl.length > 0) {
      githubIssue = parseGitHubIssueUrl(rawUrl);
      if (!githubIssue) return { ok: false, error: "GitHub Issue 链接必须形如 https://github.com/<owner>/<repo>/issues/<number>" };
    }
  }
  if (status === undefined && adminReply === undefined && !hasGitHubIssueUrl) return { ok: false, error: "未提供需要更新的字段" };
  return { ok: true, data: { id, status, adminReply, hasGitHubIssueUrl, githubIssue } };
}

export async function createGitHubIssueForTicket(
  ticket: HydratedFeedbackTicket,
  repo: string,
  env: FeedbackHandlerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<CreateGitHubIssueOutcome> {
  if (!isAllowedGitHubRepo(repo)) return { ok: false, status: 400, error: "目标 GitHub 仓库不在允许列表中。" };
  if (ticket.github_issue_url) {
    return { ok: true, created: false, alreadyLinked: true, ticket, message: "该反馈已关联 GitHub Issue。" };
  }

  const siteUrl = (env.SITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const token = env.GITHUB_ISSUES_TOKEN?.trim() ?? "";
  if (!token) {
    return {
      ok: true,
      created: false,
      fallbackUrl: buildGitHubIssueFallbackUrl(repo, ticket, siteUrl),
      message: "未配置 GITHUB_ISSUES_TOKEN，已生成预填 GitHub Issue 链接，提交后请把链接粘贴保存。",
    };
  }

  const label = defaultLabelForCategory(ticket.category);
  const requestBody: Record<string, unknown> = {
    title: issueTitleFor(ticket),
    body: formatGitHubIssueMarkdown(ticket, { siteUrl }),
    ...(label ? { labels: [label] } : {}),
  };

  try {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "user-agent": "local-ai-admin",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return { ok: false, status: 502, error: `创建 GitHub Issue 失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 140)}` : ""}` };
    }
    const data = (await response.json()) as { number?: unknown; html_url?: unknown };
    const issueNumber = parsePosInt(data.number);
    const issueUrl = trimmedStr(data.html_url);
    if (!issueNumber || !issueUrl) return { ok: false, status: 502, error: "GitHub 返回了不完整的 Issue 信息。" };
    return { ok: true, created: true, issueRepo: repo, issueNumber, issueUrl };
  } catch (err) {
    return { ok: false, status: 502, error: `请求 GitHub API 失败：${err instanceof Error ? err.message : String(err)}` };
  }
}

async function hydrateSubmitters(db: FeedbackDbClient, rows: FeedbackTicketRow[]): Promise<HydratedFeedbackTicket[]> {
  if (rows.length === 0) return [];
  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const { data, error } = await (db.from("user_profiles") as FeedbackQueryChain)
    .select("user_id, github_login, avatar_url")
    .in("user_id", userIds);
  if (error) throw new Error(error.message);

  const byUserId = new Map<string, { github_login: string; avatar_url: string }>();
  for (const prof of (data ?? []) as Array<{ user_id: string; github_login: string; avatar_url: string }>) {
    byUserId.set(prof.user_id, { github_login: prof.github_login, avatar_url: prof.avatar_url ?? "" });
  }
  return rows.map((row) => ({
    ...row,
    attachments: normalizeAttachments(row.attachments),
    github_login: byUserId.get(row.user_id)?.github_login ?? "unknown",
    avatar_url: byUserId.get(row.user_id)?.avatar_url ?? "",
  }));
}

async function fetchTicketOrError(
  db: FeedbackDbClient,
  id: number,
): Promise<{ row: FeedbackTicketRow; supportsIsFilter: boolean } | { response: FeedbackHandlerResponse }> {
  const selectQuery = ticketsTable(db).select("*");
  const eqQuery = selectQuery.eq("id", id);
  const supportsIsFilter = typeof selectQuery.is === "function" || typeof eqQuery.is === "function";
  const { data, error } = await eqQuery.maybeSingle();
  if (error) return { response: fail(error.message, 500) };
  if (!data) return { response: fail("反馈记录不存在。", 404) };
  return { row: data as FeedbackTicketRow, supportsIsFilter };
}

async function acquireGitHubIssueClaim(
  db: FeedbackDbClient,
  id: number,
  claimValue: string,
): Promise<{ claimValue: string | null } | { response: FeedbackHandlerResponse }> {
  const claimBase = ticketsTable(db)
    .update({ github_issue_repo: claimValue, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (typeof claimBase.is !== "function") return { claimValue: null };
  const claimUrlGuard = claimBase.is("github_issue_url", null);
  if (typeof claimUrlGuard.is !== "function") return { claimValue: null };
  const initial = await claimUrlGuard.is("github_issue_repo", null).select("*").maybeSingle();
  if (initial.error) return { response: fail(initial.error.message, 500) };
  if (initial.data) return { claimValue };

  const reloaded = await fetchTicketOrError(db, id);
  if ("response" in reloaded) return { response: reloaded.response };
  if (reloaded.row.github_issue_url) {
    const [ticket] = await hydrateSubmitters(db, [reloaded.row]);
    return { response: ok({ ok: true, created: false, alreadyLinked: true, ticket, message: "该反馈已关联 GitHub Issue。" }) };
  }
  if (isFreshIssueClaim(reloaded.row.github_issue_repo)) {
    return { response: issueCreationInProgressResponse() };
  }

  const takeoverBase = ticketsTable(db)
    .update({ github_issue_repo: claimValue, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (typeof takeoverBase.is !== "function") return { claimValue: null };
  const takeoverUrlGuard = takeoverBase.is("github_issue_url", null);
  const takeoverQuery =
    reloaded.row.github_issue_repo === null
      ? typeof takeoverUrlGuard.is === "function"
        ? takeoverUrlGuard.is("github_issue_repo", null)
        : null
      : takeoverUrlGuard.eq("github_issue_repo", reloaded.row.github_issue_repo);
  if (!takeoverQuery) return { claimValue: null };
  const takeover = await takeoverQuery.select("*").maybeSingle();
  if (takeover.error) return { response: fail(takeover.error.message, 500) };
  if (!takeover.data) {
    const afterTakeover = await fetchTicketOrError(db, id);
    if ("row" in afterTakeover && afterTakeover.row.github_issue_url) {
      const [ticket] = await hydrateSubmitters(db, [afterTakeover.row]);
      return { response: ok({ ok: true, created: false, alreadyLinked: true, ticket, message: "该反馈已关联 GitHub Issue。" }) };
    }
    return { response: issueCreationInProgressResponse() };
  }
  return { claimValue };
}

async function releaseGitHubIssueClaim(db: FeedbackDbClient, id: number, claimValue: string): Promise<void> {
  try {
    let query = ticketsTable(db)
      .update({ github_issue_repo: null, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("github_issue_repo", claimValue);
    if (typeof query.is === "function") query = query.is("github_issue_url", null);
    const res = await query;
    if (res?.error) {
      logger.warn("feedback_github_issue_claim_release_failed", { ticket_id: id, error: serializeError(res.error) });
    }
  } catch (err) {
    logger.warn("feedback_github_issue_claim_release_failed", { ticket_id: id, error: serializeError(err) });
  }
}

export async function handleFeedbackAction(
  db: FeedbackDbClient,
  admin: FeedbackAdminContext,
  action: string,
  payload: Record<string, unknown>,
  env: FeedbackHandlerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<FeedbackHandlerResponse | null> {
  const githubIssuesConfigured = Boolean(env.GITHUB_ISSUES_TOKEN?.trim());

  switch (action) {
    case "feedback.list": {
      const status = FEEDBACK_STATUSES.has(trimmedStr(payload.status)) ? trimmedStr(payload.status) : null;
      const source = FEEDBACK_SOURCES.has(trimmedStr(payload.source)) ? trimmedStr(payload.source) : null;
      const category = FEEDBACK_CATEGORIES.has(trimmedStr(payload.category)) ? trimmedStr(payload.category) : null;
      const errorCode = trimmedStr(payload.errorCode);
      const q = trimmedStr(payload.q);
      const limit = Math.min(Math.max(parsePosInt(payload.limit) ?? 100, 1), 200);

      let query = ticketsTable(db).select("*");
      if (status) query = query.eq("status", status);
      if (source) query = query.eq("source", source);
      if (category) query = query.eq("category", category);
      if (errorCode) query = query.ilike("error_code", `%${escapeIlike(errorCode)}%`);
      if (q) {
        const pattern = quoteFilter(`%${escapeIlike(q)}%`);
        const clauses = [`title.ilike.${pattern}`, `description.ilike.${pattern}`, `error_code.ilike.${pattern}`];
        const parsedId = /^#?(\d+)$/.test(q) ? parsePosInt(q.replace(/^#/, "")) : null;
        if (parsedId) clauses.unshift(`id.eq.${parsedId}`);
        query = query.or(clauses.join(","));
      }

      const [itemsRes, countsRes] = await Promise.all([
        query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit),
        db.rpc("admin_feedback_counts"),
      ]);
      if (itemsRes.error) return fail(itemsRes.error.message, 500);
      if (countsRes.error) return fail(countsRes.error.message, 500);

      const items = await hydrateSubmitters(db, (itemsRes.data ?? []) as FeedbackTicketRow[]);
      return ok({ items, counts: countsRes.data ?? { open: 0, investigating: 0, resolved: 0, closed: 0 }, githubIssuesConfigured });
    }

    case "feedback.update": {
      const parsed = validateFeedbackUpdate(payload);
      if (!parsed.ok) return fail(parsed.error, 400);
      const input = parsed.data;
      const loaded = await fetchTicketOrError(db, input.id);
      if ("response" in loaded) return loaded.response;

      const now = new Date().toISOString();
      const patch: Record<string, unknown> = { updated_at: now };
      if (input.status !== undefined) patch.status = input.status;
      if (input.adminReply !== undefined) {
        patch.admin_reply = input.adminReply;
        if (input.adminReply !== loaded.row.admin_reply) {
          patch.admin_replied_at = input.adminReply.length > 0 ? now : null;
          patch.admin_replied_by = input.adminReply.length > 0 ? admin.githubLogin : null;
        }
      }
      if (input.hasGitHubIssueUrl) {
        if (isFreshIssueClaim(loaded.row.github_issue_repo)) {
          return issueCreationInProgressResponse();
        }
        patch.github_issue_repo = input.githubIssue?.repo ?? null;
        patch.github_issue_number = input.githubIssue?.issueNumber ?? null;
        patch.github_issue_url = input.githubIssue?.url ?? null;
      }

      let updateQuery = ticketsTable(db).update(patch).eq("id", input.id);
      const casIssueFields = input.hasGitHubIssueUrl && typeof updateQuery.is === "function";
      if (casIssueFields) {
        updateQuery =
          loaded.row.github_issue_url === null
            ? updateQuery.is!("github_issue_url", null)
            : updateQuery.eq("github_issue_url", loaded.row.github_issue_url);
        updateQuery =
          loaded.row.github_issue_repo === null
            ? updateQuery.is!("github_issue_repo", null)
            : updateQuery.eq("github_issue_repo", loaded.row.github_issue_repo);
      }
      const selectedQuery = updateQuery.select("*");
      const { data: updated, error: updateErr } =
        casIssueFields && typeof selectedQuery.maybeSingle === "function"
          ? await selectedQuery.maybeSingle()
          : await selectedQuery.single();
      if (updateErr) return fail(updateErr.message, 500);
      if (!updated) {
        return {
          status: 409,
          body: {
            error: "该反馈的 GitHub Issue 状态已变更（可能正在自动创建或已关联其他 Issue），请刷新后重试。",
            conflict: true,
          },
        };
      }
      const [ticket] = await hydrateSubmitters(db, [updated as FeedbackTicketRow]);
      return ok({ ticket, message: "已保存。" });
    }

    case "feedback.attachment_urls": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的反馈 ID", 400);
      const loaded = await fetchTicketOrError(db, id);
      if ("response" in loaded) return loaded.response;

      const ownerPrefix = loaded.row.user_id ? `${loaded.row.user_id}/` : "";
      const paths = [
        ...new Set(
          normalizeAttachments(loaded.row.attachments)
            .map((a) => a.path)
            .filter((p) => p.length > 0 && !p.includes("..") && !p.includes("\\") && (!ownerPrefix || p.startsWith(ownerPrefix))),
        ),
      ];
      if (paths.length === 0) return ok({ ticket_id: id, urls: {}, expires_in: SIGNED_URL_EXPIRES_IN });
      if (!db.storage) return fail("附件存储服务不可用。", 500);

      const { data, error: signErr } = await db.storage.from(FEEDBACK_ATTACHMENTS_BUCKET).createSignedUrls(paths, SIGNED_URL_EXPIRES_IN);
      if (signErr) return fail(`生成附件访问链接失败：${signErr.message}`, 502);

      const urls: Record<string, string> = {};
      const failedMap = new Map<string, string>();
      for (const entry of data ?? []) {
        const signed = entry.signedUrl ?? entry.signedURL ?? null;
        const entryPath = typeof entry.path === "string" ? entry.path : "";
        if (entryPath && signed && !entry.error) urls[entryPath] = signed;
        else if (entryPath) failedMap.set(entryPath, entry.error ? String(entry.error) : "missing_signed_url");
      }
      for (const p of paths) {
        if (!Object.prototype.hasOwnProperty.call(urls, p) && !failedMap.has(p)) failedMap.set(p, "missing_signed_url");
      }
      const failed = Array.from(failedMap, ([path, error]) => ({ path, error }));
      if (Object.keys(urls).length === 0) {
        return { status: 502, body: { error: `生成附件访问链接失败：${failed[0]?.error ?? "unknown_error"}`, failed } };
      }
      return ok({ ticket_id: id, urls, ...(failed.length > 0 ? { failed } : {}), expires_in: SIGNED_URL_EXPIRES_IN });
    }

    case "feedback.create_github_issue": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的反馈 ID", 400);
      const repo = trimmedStr(payload.repo);
      if (!isAllowedGitHubRepo(repo)) return fail("目标 GitHub 仓库不在允许列表中。", 400);

      return withTicketIssueLock(id, async () => {
        const loaded = await fetchTicketOrError(db, id);
        if ("response" in loaded) return loaded.response;

        const [hydrated] = await hydrateSubmitters(db, [loaded.row]);
        if (hydrated.github_issue_url) {
          return ok({ ok: true, created: false, alreadyLinked: true, ticket: hydrated, message: "该反馈已关联 GitHub Issue。" });
        }

        const hasToken = Boolean(env.GITHUB_ISSUES_TOKEN?.trim());
        if (!hasToken) {
          const outcome = await createGitHubIssueForTicket(hydrated, repo, env, fetchImpl);
          if (!outcome.ok) return fail(outcome.error, outcome.status);
          return ok({
            ok: true,
            created: false,
            ...("fallbackUrl" in outcome ? { fallbackUrl: outcome.fallbackUrl } : {}),
            ...("message" in outcome ? { message: outcome.message } : {}),
          });
        }

        if (isFreshIssueClaim(loaded.row.github_issue_repo)) {
          return issueCreationInProgressResponse();
        }

        let claimValue: string | null = null;
        if (loaded.supportsIsFilter) {
          const claimed = await acquireGitHubIssueClaim(db, id, makeIssueClaimSentinel());
          if ("response" in claimed) return claimed.response;
          claimValue = claimed.claimValue;
        }

        let outcome: CreateGitHubIssueOutcome;
        try {
          outcome = await createGitHubIssueForTicket(hydrated, repo, env, fetchImpl);
        } catch (err) {
          if (claimValue) await releaseGitHubIssueClaim(db, id, claimValue);
          throw err;
        }
        if (!outcome.ok) {
          if (claimValue) await releaseGitHubIssueClaim(db, id, claimValue);
          return fail(outcome.error, outcome.status);
        }
        if (!outcome.created) {
          if (claimValue) await releaseGitHubIssueClaim(db, id, claimValue);
          return "alreadyLinked" in outcome
            ? ok({ ok: true, created: false, alreadyLinked: true, ticket: outcome.ticket, message: outcome.message })
            : ok({ ok: true, created: false, fallbackUrl: outcome.fallbackUrl, message: outcome.message });
        }

        let updated: unknown = null;
        let updateErr: unknown = null;
        try {
          let updateQuery = ticketsTable(db)
            .update({
              github_issue_repo: outcome.issueRepo,
              github_issue_number: outcome.issueNumber,
              github_issue_url: outcome.issueUrl,
              updated_at: new Date().toISOString(),
            })
            .eq("id", id);
          if (typeof updateQuery.is === "function") {
            updateQuery = updateQuery.is("github_issue_url", null);
          }
          if (claimValue) {
            updateQuery = updateQuery.eq("github_issue_repo", claimValue);
          }
          const selectedQuery = updateQuery.select("*");
          const res =
            typeof selectedQuery.maybeSingle === "function"
              ? await selectedQuery.maybeSingle()
              : await selectedQuery.single();
          updated = res.data;
          updateErr = res.error;
        } catch (err) {
          updateErr = err;
        }

        if (updateErr) {
          const errMessage =
            updateErr instanceof Error
              ? updateErr.message
              : typeof (updateErr as { message?: unknown }).message === "string"
                ? String((updateErr as { message: string }).message)
                : String(updateErr);
          logger.error("feedback_github_issue_persist_failed", {
            ticket_id: id,
            admin_login: admin.githubLogin,
            github_issue_repo: outcome.issueRepo,
            github_issue_number: outcome.issueNumber,
            github_issue_url: outcome.issueUrl,
            error: serializeError(updateErr),
          });
          return {
            status: 500,
            body: {
              error: `GitHub Issue ${outcome.issueRepo}#${outcome.issueNumber} 已创建（${outcome.issueUrl}），但保存失败：${errMessage}。请直接保存该链接，避免重复创建。`,
              partial: true,
              github_issue_repo: outcome.issueRepo,
              github_issue_number: outcome.issueNumber,
              github_issue_url: outcome.issueUrl,
            },
          };
        }

        if (!updated) {
          const reloaded = await fetchTicketOrError(db, id);
          const existingUrl = "row" in reloaded ? reloaded.row.github_issue_url : null;
          logger.error("feedback_github_issue_link_conflict", {
            ticket_id: id,
            admin_login: admin.githubLogin,
            existing_github_issue_url: existingUrl,
            github_issue_repo: outcome.issueRepo,
            github_issue_number: outcome.issueNumber,
            github_issue_url: outcome.issueUrl,
          });
          if ("row" in reloaded && reloaded.row.github_issue_url) {
            const [existingTicket] = await hydrateSubmitters(db, [reloaded.row]);
            return {
              status: 409,
              body: {
                error: `该反馈已关联 GitHub Issue（${reloaded.row.github_issue_url}），本次额外创建的 ${outcome.issueRepo}#${outcome.issueNumber}（${outcome.issueUrl}）未覆盖原记录，请手动核对。`,
                conflict: true,
                ticket: existingTicket,
                github_issue_repo: outcome.issueRepo,
                github_issue_number: outcome.issueNumber,
                github_issue_url: outcome.issueUrl,
              },
            };
          }
          return {
            status: 500,
            body: {
              error: `GitHub Issue ${outcome.issueRepo}#${outcome.issueNumber} 已创建（${outcome.issueUrl}），但未匹配到可更新的反馈记录。`,
              partial: true,
              github_issue_repo: outcome.issueRepo,
              github_issue_number: outcome.issueNumber,
              github_issue_url: outcome.issueUrl,
            },
          };
        }

        const updatedRow = updated as FeedbackTicketRow;
        const ticket: HydratedFeedbackTicket = {
          ...updatedRow,
          attachments: normalizeAttachments(updatedRow.attachments),
          github_login: hydrated.github_login,
          avatar_url: hydrated.avatar_url,
        };
        return ok({ ok: true, created: true, ticket, message: `已创建 GitHub Issue ${outcome.issueRepo}#${outcome.issueNumber}。` });
      });
    }

    default:
      return null;
  }
}
