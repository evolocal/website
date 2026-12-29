import { createLogger, serializeError } from "../_shared/logger.ts";
import type {
  FeedbackAttachment,
  FeedbackAttachmentContentType,
  FeedbackTicketRow,
  HydratedFeedbackTicket,
} from "./feedback-format.ts";

export interface FeedbackHandlerResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface QueryResult<T = unknown> {
  data: T | null;
  error: { message: string; code?: string } | null;
  count?: number | null;
}

interface SignedUrlEntryLinks {
  signedUrl: string | null;
  signedURL?: string | null;
}

export interface SignedUrlItem extends SignedUrlEntryLinks {
  path: string | null;
  error?: string | null;
}

export interface FeedbackStorageBucket {
  createSignedUrls(paths: string[], expiresIn: number): PromiseLike<QueryResult<SignedUrlItem[]>>;
}

export interface FeedbackDbClient {
  from(table: string): unknown;
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<QueryResult<unknown>>;
  storage?: { from(bucket: string): FeedbackStorageBucket };
}

const ISSUE_CLAIM_PREFIX = "pending:";
const ISSUE_CLAIM_TTL_MS = 60_000;
const logger = createLogger("edge:admin-api:feedback");

export const ok = (body: Record<string, unknown>, status = 200): FeedbackHandlerResponse => ({
  status,
  body,
});
export const fail = (error: string, status = 400): FeedbackHandlerResponse => ({
  status,
  body: { error },
});
export const trimmedStr = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parsePosInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function hasQueryMethod(target: unknown, method: string): boolean {
  return isRecord(target) && typeof target[method] === "function";
}

export function callQueryMethod(target: unknown, method: string, ...args: unknown[]): unknown {
  if (!isRecord(target)) {
    throw new Error(`Invalid query target for ${method}`);
  }
  const fn = target[method];
  if (typeof fn !== "function") {
    throw new Error(`Query target missing method ${method}`);
  }
  return Reflect.apply(fn, target, args);
}

export async function awaitQueryResult(target: unknown): Promise<QueryResult<unknown>> {
  const resolved: unknown = await Promise.resolve(target);
  if (!isRecord(resolved)) {
    return { data: null, error: null, count: null };
  }
  const rawErr = resolved.error;
  const error =
    rawErr === null || rawErr === undefined
      ? null
      : isRecord(rawErr) && typeof rawErr.message === "string"
        ? {
            message: rawErr.message,
            code: typeof rawErr.code === "string" ? rawErr.code : undefined,
          }
        : { message: String(rawErr) };
  const count = typeof resolved.count === "number" ? resolved.count : null;
  return { data: "data" in resolved ? resolved.data : null, error, count };
}

function isFeedbackAttachmentContentType(value: unknown): value is FeedbackAttachmentContentType {
  return value === "image/png" || value === "image/jpeg" || value === "image/webp";
}

function parseOptionalDim(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function normalizeAttachments(raw: unknown): FeedbackAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: FeedbackAttachment[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const path = trimmedStr(item.path);
    const filename = trimmedStr(item.filename);
    const contentType = item.content_type;
    const sizeBytes = typeof item.size_bytes === "number" ? item.size_bytes : NaN;
    const width = parseOptionalDim(item.width);
    const height = parseOptionalDim(item.height);
    if (!path || !filename || !isFeedbackAttachmentContentType(contentType)) continue;
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || width === undefined || height === undefined) {
      continue;
    }
    out.push({ path, filename, content_type: contentType, size_bytes: sizeBytes, width, height });
    if (out.length >= 3) break;
  }
  return out;
}

export function parseFeedbackTicketRow(value: unknown): FeedbackTicketRow | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "number" ||
    typeof value.user_id !== "string" ||
    typeof value.schema_version !== "string" ||
    typeof value.source !== "string" ||
    typeof value.category !== "string" ||
    typeof value.title !== "string" ||
    typeof value.description !== "string" ||
    typeof value.status !== "string" ||
    typeof value.error_code !== "string" ||
    typeof value.app_version !== "string" ||
    typeof value.os_platform !== "string" ||
    typeof value.hardware_label !== "string" ||
    typeof value.hardware_class !== "string" ||
    typeof value.admin_reply !== "string" ||
    typeof value.created_at !== "string" ||
    typeof value.updated_at !== "string"
  ) {
    return null;
  }
  return {
    id: value.id,
    user_id: value.user_id,
    schema_version: value.schema_version,
    source: value.source,
    category: value.category,
    title: value.title,
    description: value.description,
    status: value.status,
    error_code: value.error_code,
    app_version: value.app_version,
    os_platform: value.os_platform,
    hardware_label: value.hardware_label,
    hardware_class: value.hardware_class,
    diagnostics: isRecord(value.diagnostics) ? value.diagnostics : null,
    attachments: normalizeAttachments(value.attachments),
    admin_reply: value.admin_reply,
    admin_replied_at: typeof value.admin_replied_at === "string" ? value.admin_replied_at : null,
    admin_replied_by: typeof value.admin_replied_by === "string" ? value.admin_replied_by : null,
    github_issue_repo: typeof value.github_issue_repo === "string" ? value.github_issue_repo : null,
    github_issue_number:
      typeof value.github_issue_number === "number" ? value.github_issue_number : null,
    github_issue_url: typeof value.github_issue_url === "string" ? value.github_issue_url : null,
    created_at: value.created_at,
    updated_at: value.updated_at,
  };
}

export function makeIssueClaimSentinel(nowMs = Date.now()): string {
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

export function isFreshIssueClaim(value: string | null | undefined, nowMs = Date.now()): boolean {
  const ts = parseIssueClaimTimestamp(value);
  return ts !== null && nowMs - ts < ISSUE_CLAIM_TTL_MS;
}

export const issueCreationInProgressResponse = (): FeedbackHandlerResponse => ({
  status: 409,
  body: { error: "该反馈正在创建 GitHub Issue，请稍后刷新核对。", conflict: true, inProgress: true },
});

export async function hydrateSubmitters(
  db: FeedbackDbClient,
  rows: FeedbackTicketRow[],
): Promise<HydratedFeedbackTicket[]> {
  if (rows.length === 0) return [];
  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const profileQuery = callQueryMethod(
    callQueryMethod(db.from("user_profiles"), "select", "user_id, github_login, avatar_url"),
    "in",
    "user_id",
    userIds,
  );
  const { data, error } = await awaitQueryResult(profileQuery);
  if (error) throw new Error(error.message);

  const byUserId = new Map<string, { github_login: string; avatar_url: string }>();
  if (Array.isArray(data)) {
    for (const prof of data) {
      if (!isRecord(prof) || typeof prof.user_id !== "string" || typeof prof.github_login !== "string") {
        continue;
      }
      byUserId.set(prof.user_id, {
        github_login: prof.github_login,
        avatar_url: typeof prof.avatar_url === "string" ? prof.avatar_url : "",
      });
    }
  }
  return rows.map((row) => {
    const profile = byUserId.get(row.user_id);
    return {
      ...row,
      attachments: normalizeAttachments(row.attachments),
      github_login: profile ? profile.github_login : "unknown",
      avatar_url: profile ? profile.avatar_url : "",
    };
  });
}

export async function fetchTicketOrError(
  db: FeedbackDbClient,
  id: number,
): Promise<{ row: FeedbackTicketRow; supportsIsFilter: boolean } | { response: FeedbackHandlerResponse }> {
  const selectQuery = callQueryMethod(db.from("feedback_tickets"), "select", "*");
  const eqQuery = callQueryMethod(selectQuery, "eq", "id", id);
  const supportsIsFilter = hasQueryMethod(selectQuery, "is") || hasQueryMethod(eqQuery, "is");
  const { data, error } = await awaitQueryResult(callQueryMethod(eqQuery, "maybeSingle"));
  if (error) return { response: fail(error.message, 500) };
  const row = parseFeedbackTicketRow(data);
  if (!row) return { response: fail("反馈记录不存在。", 404) };
  return { row, supportsIsFilter };
}

export async function acquireGitHubIssueClaim(
  db: FeedbackDbClient,
  id: number,
  claimValue: string,
): Promise<{ claimValue: string | null } | { response: FeedbackHandlerResponse }> {
  const claimBase = callQueryMethod(
    callQueryMethod(db.from("feedback_tickets"), "update", {
      github_issue_repo: claimValue,
      updated_at: new Date().toISOString(),
    }),
    "eq",
    "id",
    id,
  );
  if (!hasQueryMethod(claimBase, "is")) return { claimValue: null };
  const claimUrlGuard = callQueryMethod(claimBase, "is", "github_issue_url", null);
  if (!hasQueryMethod(claimUrlGuard, "is")) return { claimValue: null };
  const initialTarget = callQueryMethod(
    callQueryMethod(callQueryMethod(claimUrlGuard, "is", "github_issue_repo", null), "select", "*"),
    "maybeSingle",
  );
  const initial = await awaitQueryResult(initialTarget);
  if (initial.error) return { response: fail(initial.error.message, 500) };
  if (initial.data) return { claimValue };

  const reloaded = await fetchTicketOrError(db, id);
  if ("response" in reloaded) return { response: reloaded.response };
  if (reloaded.row.github_issue_url) {
    const [ticket] = await hydrateSubmitters(db, [reloaded.row]);
    return {
      response: ok({
        ok: true,
        created: false,
        alreadyLinked: true,
        ticket,
        message: "该反馈已关联 GitHub Issue。",
      }),
    };
  }
  if (isFreshIssueClaim(reloaded.row.github_issue_repo)) {
    return { response: issueCreationInProgressResponse() };
  }

  const takeoverBase = callQueryMethod(
    callQueryMethod(db.from("feedback_tickets"), "update", {
      github_issue_repo: claimValue,
      updated_at: new Date().toISOString(),
    }),
    "eq",
    "id",
    id,
  );
  if (!hasQueryMethod(takeoverBase, "is")) return { claimValue: null };
  const takeoverUrlGuard = callQueryMethod(takeoverBase, "is", "github_issue_url", null);
  const takeoverQuery =
    reloaded.row.github_issue_repo === null
      ? hasQueryMethod(takeoverUrlGuard, "is")
        ? callQueryMethod(takeoverUrlGuard, "is", "github_issue_repo", null)
        : null
      : callQueryMethod(takeoverUrlGuard, "eq", "github_issue_repo", reloaded.row.github_issue_repo);
  if (!takeoverQuery) return { claimValue: null };
  const takeover = await awaitQueryResult(
    callQueryMethod(callQueryMethod(takeoverQuery, "select", "*"), "maybeSingle"),
  );
  if (takeover.error) return { response: fail(takeover.error.message, 500) };
  if (!takeover.data) {
    const afterTakeover = await fetchTicketOrError(db, id);
    if ("row" in afterTakeover && afterTakeover.row.github_issue_url) {
      const [ticket] = await hydrateSubmitters(db, [afterTakeover.row]);
      return {
        response: ok({
          ok: true,
          created: false,
          alreadyLinked: true,
          ticket,
          message: "该反馈已关联 GitHub Issue。",
        }),
      };
    }
    return { response: issueCreationInProgressResponse() };
  }
  return { claimValue };
}

export async function releaseGitHubIssueClaim(
  db: FeedbackDbClient,
  id: number,
  claimValue: string,
): Promise<void> {
  try {
    let query = callQueryMethod(
      callQueryMethod(
        callQueryMethod(db.from("feedback_tickets"), "update", {
          github_issue_repo: null,
          updated_at: new Date().toISOString(),
        }),
        "eq",
        "id",
        id,
      ),
      "eq",
      "github_issue_repo",
      claimValue,
    );
    if (hasQueryMethod(query, "is")) {
      query = callQueryMethod(query, "is", "github_issue_url", null);
    }
    const res = await awaitQueryResult(query);
    if (res.error) {
      logger.warn("feedback_github_issue_claim_release_failed", {
        ticket_id: id,
        error: serializeError(res.error),
      });
    }
  } catch (err) {
    logger.warn("feedback_github_issue_claim_release_failed", {
      ticket_id: id,
      error: serializeError(err),
    });
  }
}
