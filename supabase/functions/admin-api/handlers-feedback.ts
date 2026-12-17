export interface FeedbackHandlerResponse { status: number; body: Record<string, unknown>; }
interface QueryResult<T = unknown> { data: T | null; error: { message: string } | null; }

interface FeedbackQueryChain extends PromiseLike<QueryResult<unknown[]>> {
  select(columns: string): FeedbackQueryChain;
  update(patch: Record<string, unknown>): FeedbackQueryChain;
  eq(column: string, value: unknown): FeedbackQueryChain;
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

export const ALLOWED_GITHUB_REPOS = ["evolocal/inferyard", "evolocal/website"] as const;
export type AllowedGitHubRepo = (typeof ALLOWED_GITHUB_REPOS)[number];
export const FEEDBACK_STATUSES = new Set(["open", "investigating", "resolved", "closed"]);
export const FEEDBACK_SOURCES = new Set(["studio", "cli", "web"]);
export const FEEDBACK_CATEGORIES = new Set(["bug", "feature", "model_request", "other"]);

export type FeedbackAttachmentContentType = "image/png" | "image/jpeg" | "image/webp";

export interface FeedbackAttachment {
  path: string;
  filename: string;
  content_type: FeedbackAttachmentContentType;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

export interface FeedbackAdminContext { githubLogin: string; }
export interface FeedbackHandlerEnv { GITHUB_ISSUES_TOKEN?: string; SITE_URL?: string; }
export interface ParsedGitHubIssueLink { repo: string; issueNumber: number; url: string; }

export interface FeedbackTicketRow {
  id: number;
  user_id: string;
  schema_version: string;
  source: string;
  category: string;
  title: string;
  description: string;
  status: string;
  error_code: string;
  app_version: string;
  os_platform: string;
  hardware_label: string;
  hardware_class: string;
  diagnostics: Record<string, unknown> | null;
  attachments?: FeedbackAttachment[];
  admin_reply: string;
  admin_replied_at: string | null;
  admin_replied_by: string | null;
  github_issue_repo: string | null;
  github_issue_number: number | null;
  github_issue_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface HydratedFeedbackTicket extends Omit<FeedbackTicketRow, "attachments"> {
  attachments: FeedbackAttachment[];
  github_login: string;
  avatar_url: string;
}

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

const ALLOWED_GITHUB_REPO_SET = new Set<string>(ALLOWED_GITHUB_REPOS);
const VALID_ATTACHMENT_TYPES = new Set<string>(["image/png", "image/jpeg", "image/webp"]);
const GITHUB_ISSUE_URL_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9]\d*)\/?$/;
const DEFAULT_SITE_URL = "https://evolocal.ai";
const MAX_FALLBACK_URL_BYTES = 6000;
const URL_TRUNCATED_MARKER = "…（完整内容请查看管理后台）";
const FEEDBACK_ATTACHMENTS_BUCKET = "feedback-attachments";
const SIGNED_URL_EXPIRES_IN = 3600;
const PRIVATE_ATTACHMENT_URL_RE = /https?:\/\/[^\s)>'"\]]+\/storage\/v1\/object\/(?:sign|authenticated|public)\/feedback-attachments\/[^\s)>'"\]]+/gi;
const REDACTED_ATTACHMENT_URL = "[私有截图链接已隐藏]";
const CATEGORY_LABELS: Record<string, string> = { bug: "Bug 反馈", feature: "功能建议", model_request: "模型或引擎需求", other: "其他" };
const SOURCE_LABELS: Record<string, string> = { studio: "Studio", cli: "CLI", web: "网页" };

const ok = (body: Record<string, unknown>, status = 200): FeedbackHandlerResponse => ({ status, body });
const fail = (error: string, status = 400): FeedbackHandlerResponse => ({ status, body: { error } });
const trimmedStr = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const ticketsTable = (db: FeedbackDbClient) => db.from("feedback_tickets") as FeedbackQueryChain;
const escapeIlike = (v: string): string => v.replace(/[\\%_]/g, "\\$&");
const quoteFilter = (v: string): string => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const escapeCell = (v: string): string => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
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

export function isAllowedGitHubRepo(value: unknown): value is AllowedGitHubRepo {
  return typeof value === "string" && ALLOWED_GITHUB_REPO_SET.has(value);
}

export function parseGitHubIssueUrl(raw: string): ParsedGitHubIssueLink | null {
  const match = GITHUB_ISSUE_URL_RE.exec(raw.trim());
  if (!match) return null;
  const repo = `${match[1]}/${match[2]}`;
  const issueNumber = Number(match[3]);
  return Number.isSafeInteger(issueNumber) && issueNumber > 0
    ? { repo, issueNumber, url: `https://github.com/${repo}/issues/${issueNumber}` }
    : null;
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

export const redactPrivateAttachmentUrls = (text: string): string => text.replace(PRIVATE_ATTACHMENT_URL_RE, REDACTED_ATTACHMENT_URL);

function defaultLabelForCategory(category: string): string | null {
  return category === "bug" ? "bug" : category === "feature" || category === "model_request" ? "enhancement" : null;
}

function issueTitleFor(ticket: HydratedFeedbackTicket): string {
  return redactPrivateAttachmentUrls(`[${CATEGORY_LABELS[ticket.category] ?? ticket.category}] ${ticket.title}`);
}

export function formatGitHubIssueMarkdown(
  ticket: HydratedFeedbackTicket,
  options?: { siteUrl?: string },
): string {
  const siteUrl = (options?.siteUrl?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const attachmentCount = Array.isArray(ticket.attachments) ? ticket.attachments.length : 0;
  const rows: Array<[string, string]> = [
    ["反馈编号", `#${ticket.id}`],
    ["分类", `${CATEGORY_LABELS[ticket.category] ?? ticket.category} (${ticket.category})`],
    ["来源", `${SOURCE_LABELS[ticket.source] ?? ticket.source} (${ticket.source})`],
  ];
  const submitterLogin = redactPrivateAttachmentUrls(ticket.github_login.trim());
  if (submitterLogin && submitterLogin !== "unknown") rows.push(["提交者", `@${submitterLogin}`]);
  if (ticket.error_code) rows.push(["错误码", `\`${redactPrivateAttachmentUrls(ticket.error_code)}\``]);
  if (ticket.app_version) rows.push(["应用版本", redactPrivateAttachmentUrls(ticket.app_version)]);
  if (ticket.os_platform) rows.push(["操作系统", redactPrivateAttachmentUrls(ticket.os_platform)]);
  if (ticket.hardware_label || ticket.hardware_class) {
    const hw = [ticket.hardware_label, ticket.hardware_class ? `(${ticket.hardware_class})` : ""].filter(Boolean).join(" ");
    rows.push(["硬件环境", redactPrivateAttachmentUrls(hw)]);
  }
  if (attachmentCount > 0) rows.push(["截图附件", `${attachmentCount} 张（仅后台可见）`]);

  const lines: string[] = ["| 字段 | 值 |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${escapeCell(v)} |`), ""];
  const description = redactPrivateAttachmentUrls(ticket.description.trim());
  if (description) lines.push("## 详细说明", "", description, "");
  const privacyNote =
    attachmentCount > 0
      ? `> 详细脱敏诊断包与私有截图附件请在管理后台工单 #${ticket.id} 查看，未自动公开。`
      : `> 详细脱敏诊断包请在管理后台工单 #${ticket.id} 查看，未自动公开。`;
  lines.push(privacyNote, "", "---", `来源后台：${siteUrl}/admin/feedback?q=%23${ticket.id}`);
  return lines.join("\n");
}

function fitWithinUrlCap(maxLen: number, buildUrl: (prefixLen: number) => string): string {
  let lo = 0;
  let hi = maxLen;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (buildUrl(mid).length <= MAX_FALLBACK_URL_BYTES) lo = mid;
    else hi = mid - 1;
  }
  return buildUrl(lo);
}

export function buildGitHubIssueFallbackUrl(
  repo: AllowedGitHubRepo,
  ticket: HydratedFeedbackTicket,
  siteUrl = DEFAULT_SITE_URL,
): string {
  const title = issueTitleFor(ticket);
  const label = defaultLabelForCategory(ticket.category);
  const makeUrl = (body: string): string => {
    const params = new URLSearchParams({ title, body });
    if (label) params.set("labels", label);
    return `https://github.com/${repo}/issues/new?${params.toString()}`;
  };

  const fullBody = formatGitHubIssueMarkdown(ticket, { siteUrl });
  const fullUrl = makeUrl(fullBody);
  if (fullUrl.length <= MAX_FALLBACK_URL_BYTES) return fullUrl;

  const descChars = Array.from(redactPrivateAttachmentUrls(ticket.description.trim()));
  const buildDescUrl = (n: number) =>
    makeUrl(formatGitHubIssueMarkdown({ ...ticket, description: `${descChars.slice(0, n).join("")}${URL_TRUNCATED_MARKER}` }, { siteUrl }));
  if (descChars.length > 0 && buildDescUrl(0).length <= MAX_FALLBACK_URL_BYTES) {
    return fitWithinUrlCap(descChars.length, buildDescUrl);
  }
  const bodyChars = Array.from(fullBody);
  return fitWithinUrlCap(bodyChars.length, (n) => makeUrl(`${bodyChars.slice(0, n).join("")}${URL_TRUNCATED_MARKER}`));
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
): Promise<{ row: FeedbackTicketRow } | { response: FeedbackHandlerResponse }> {
  const { data, error } = await ticketsTable(db).select("*").eq("id", id).maybeSingle();
  if (error) return { response: fail(error.message, 500) };
  if (!data) return { response: fail("反馈记录不存在。", 404) };
  return { row: data as FeedbackTicketRow };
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
        patch.github_issue_repo = input.githubIssue?.repo ?? null;
        patch.github_issue_number = input.githubIssue?.issueNumber ?? null;
        patch.github_issue_url = input.githubIssue?.url ?? null;
      }

      const { data: updated, error: updateErr } = await ticketsTable(db).update(patch).eq("id", input.id).select("*").single();
      if (updateErr) return fail(updateErr.message, 500);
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
      for (const entry of data ?? []) {
        const signed = entry.signedUrl ?? entry.signedURL ?? null;
        if (entry.path && signed && !entry.error) urls[entry.path] = signed;
      }
      return ok({ ticket_id: id, urls, expires_in: SIGNED_URL_EXPIRES_IN });
    }

    case "feedback.create_github_issue": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的反馈 ID", 400);
      const repo = trimmedStr(payload.repo);
      if (!isAllowedGitHubRepo(repo)) return fail("目标 GitHub 仓库不在允许列表中。", 400);
      const loaded = await fetchTicketOrError(db, id);
      if ("response" in loaded) return loaded.response;

      const [hydrated] = await hydrateSubmitters(db, [loaded.row]);
      const outcome = await createGitHubIssueForTicket(hydrated, repo, env, fetchImpl);
      if (!outcome.ok) return fail(outcome.error, outcome.status);
      if (!outcome.created) {
        return "alreadyLinked" in outcome
          ? ok({ ok: true, created: false, alreadyLinked: true, ticket: outcome.ticket, message: outcome.message })
          : ok({ ok: true, created: false, fallbackUrl: outcome.fallbackUrl, message: outcome.message });
      }

      const { data: updated, error: updateErr } = await ticketsTable(db)
        .update({
          github_issue_repo: outcome.issueRepo,
          github_issue_number: outcome.issueNumber,
          github_issue_url: outcome.issueUrl,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select("*")
        .single();
      if (updateErr) return fail(updateErr.message, 500);
      const [ticket] = await hydrateSubmitters(db, [updated as FeedbackTicketRow]);
      return ok({ ok: true, created: true, ticket, message: `已创建 GitHub Issue ${outcome.issueRepo}#${outcome.issueNumber}。` });
    }

    default:
      return null;
  }
}
