import { createLogger, serializeError } from "../_shared/logger.ts";
import {
  acquireGitHubIssueClaim,
  awaitQueryResult,
  callQueryMethod,
  fail,
  fetchTicketOrError,
  hasQueryMethod,
  hydrateSubmitters,
  isFreshIssueClaim,
  isRecord,
  issueCreationInProgressResponse,
  makeIssueClaimSentinel,
  normalizeAttachments,
  ok,
  parseFeedbackTicketRow,
  parsePosInt,
  releaseGitHubIssueClaim,
  trimmedStr,
  type FeedbackDbClient,
  type FeedbackHandlerResponse,
  type FeedbackStorageBucket,
} from "./feedback-db.ts";
import {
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
} from "./feedback-format.ts";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_SOURCES,
  FEEDBACK_STATUSES,
  createGitHubIssueForTicket,
  validateFeedbackUpdate,
  type CreateGitHubIssueOutcome,
  type FeedbackHandlerEnv,
  type ValidFeedbackUpdate,
} from "./feedback-github.ts";

export {
  ALLOWED_GITHUB_REPOS,
  FEEDBACK_CATEGORIES,
  FEEDBACK_SOURCES,
  FEEDBACK_STATUSES,
  buildGitHubIssueFallbackUrl,
  createGitHubIssueForTicket,
  formatGitHubIssueMarkdown,
  isAllowedGitHubRepo,
  parseGitHubIssueUrl,
  redactPrivateAttachmentUrls,
  validateFeedbackUpdate,
  type AllowedGitHubRepo,
  type CreateGitHubIssueOutcome,
  type FeedbackAttachment,
  type FeedbackAttachmentContentType,
  type FeedbackDbClient,
  type FeedbackHandlerEnv,
  type FeedbackHandlerResponse,
  type FeedbackStorageBucket,
  type FeedbackTicketRow,
  type HydratedFeedbackTicket,
  type ParsedGitHubIssueLink,
  type ValidFeedbackUpdate,
};

export interface FeedbackAdminContext {
  githubLogin: string;
}

const FEEDBACK_ATTACHMENTS_BUCKET = "feedback-attachments";
const SIGNED_URL_EXPIRES_IN = 3600;
const logger = createLogger("edge:admin-api:feedback");
const inFlightIssueCreations = new Map<number, Promise<void>>();

const escapeIlike = (v: string): string => v.replace(/[\\%_]/g, "\\$&");
const quoteFilter = (v: string): string => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

async function withTicketIssueLock<T>(ticketId: number, fn: () => Promise<T>): Promise<T> {
  const prev = inFlightIssueCreations.get(ticketId) ?? Promise.resolve();
  let release: () => void = () => {};
  const tail = prev.then(() => new Promise<void>((resolve) => {
    release = resolve;
  }));
  inFlightIssueCreations.set(ticketId, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (inFlightIssueCreations.get(ticketId) === tail) inFlightIssueCreations.delete(ticketId);
  }
}

async function handleFeedbackList(
  db: FeedbackDbClient,
  payload: Record<string, unknown>,
  githubIssuesConfigured: boolean,
): Promise<FeedbackHandlerResponse> {
  const rawStatus = trimmedStr(payload.status);
  const status = FEEDBACK_STATUSES.has(rawStatus) ? rawStatus : null;
  const rawSource = trimmedStr(payload.source);
  const source = FEEDBACK_SOURCES.has(rawSource) ? rawSource : null;
  const rawCategory = trimmedStr(payload.category);
  const category = FEEDBACK_CATEGORIES.has(rawCategory) ? rawCategory : null;
  const errorCode = trimmedStr(payload.errorCode);
  const q = trimmedStr(payload.q);
  const limit = Math.min(Math.max(parsePosInt(payload.limit) ?? 100, 1), 200);

  let query = callQueryMethod(db.from("feedback_tickets"), "select", "*");
  if (status) query = callQueryMethod(query, "eq", "status", status);
  if (source) query = callQueryMethod(query, "eq", "source", source);
  if (category) query = callQueryMethod(query, "eq", "category", category);
  if (errorCode) query = callQueryMethod(query, "ilike", "error_code", `%${escapeIlike(errorCode)}%`);
  if (q) {
    const pattern = quoteFilter(`%${escapeIlike(q)}%`);
    const clauses = [`title.ilike.${pattern}`, `description.ilike.${pattern}`, `error_code.ilike.${pattern}`];
    const parsedId = /^#?(\d+)$/.test(q) ? parsePosInt(q.replace(/^#/, "")) : null;
    if (parsedId) clauses.unshift(`id.eq.${parsedId}`);
    query = callQueryMethod(query, "or", clauses.join(","));
  }

  const ordered = callQueryMethod(
    callQueryMethod(query, "order", "created_at", { ascending: false }),
    "order",
    "id",
    { ascending: false },
  );
  const [itemsRes, countsRes] = await Promise.all([
    awaitQueryResult(callQueryMethod(ordered, "limit", limit)),
    db.rpc("admin_feedback_counts"),
  ]);
  if (itemsRes.error) return fail(itemsRes.error.message, 500);
  if (countsRes.error) return fail(countsRes.error.message, 500);

  const rawRows = Array.isArray(itemsRes.data) ? itemsRes.data : [];
  const rows: FeedbackTicketRow[] = [];
  for (const item of rawRows) {
    const parsedRow = parseFeedbackTicketRow(item);
    if (parsedRow) rows.push(parsedRow);
  }
  const items = await hydrateSubmitters(db, rows);
  const counts = countsRes.data ?? { open: 0, investigating: 0, resolved: 0, closed: 0 };
  return ok({ items, counts, githubIssuesConfigured });
}

async function handleFeedbackUpdate(
  db: FeedbackDbClient,
  admin: FeedbackAdminContext,
  payload: Record<string, unknown>,
): Promise<FeedbackHandlerResponse> {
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
    if (input.githubIssue) {
      patch.github_issue_repo = input.githubIssue.repo;
      patch.github_issue_number = input.githubIssue.issueNumber;
      patch.github_issue_url = input.githubIssue.url;
    } else {
      patch.github_issue_repo = null;
      patch.github_issue_number = null;
      patch.github_issue_url = null;
    }
  }

  let updateQuery = callQueryMethod(
    callQueryMethod(db.from("feedback_tickets"), "update", patch),
    "eq",
    "id",
    input.id,
  );
  const casIssueFields = input.hasGitHubIssueUrl && hasQueryMethod(updateQuery, "is");
  if (casIssueFields) {
    updateQuery =
      loaded.row.github_issue_url === null
        ? callQueryMethod(updateQuery, "is", "github_issue_url", null)
        : callQueryMethod(updateQuery, "eq", "github_issue_url", loaded.row.github_issue_url);
    updateQuery =
      loaded.row.github_issue_repo === null
        ? callQueryMethod(updateQuery, "is", "github_issue_repo", null)
        : callQueryMethod(updateQuery, "eq", "github_issue_repo", loaded.row.github_issue_repo);
  }
  const selectedQuery = callQueryMethod(updateQuery, "select", "*");
  const finalQuery =
    casIssueFields && hasQueryMethod(selectedQuery, "maybeSingle")
      ? callQueryMethod(selectedQuery, "maybeSingle")
      : callQueryMethod(selectedQuery, "single");
  const { data: updated, error: updateErr } = await awaitQueryResult(finalQuery);
  if (updateErr) return fail(updateErr.message, 500);
  const updatedRow = parseFeedbackTicketRow(updated);
  if (!updatedRow) {
    return {
      status: 409,
      body: {
        error: "该反馈的 GitHub Issue 状态已变更（可能正在自动创建或已关联其他 Issue），请刷新后重试。",
        conflict: true,
      },
    };
  }
  const [ticket] = await hydrateSubmitters(db, [updatedRow]);
  return ok({ ticket, message: "已保存。" });
}

async function handleFeedbackAttachmentUrls(
  db: FeedbackDbClient,
  payload: Record<string, unknown>,
): Promise<FeedbackHandlerResponse> {
  const id = parsePosInt(payload.id);
  if (!id) return fail("无效的反馈 ID", 400);
  const loaded = await fetchTicketOrError(db, id);
  if ("response" in loaded) return loaded.response;

  const ownerPrefix = loaded.row.user_id ? `${loaded.row.user_id}/` : "";
  const paths = [
    ...new Set(
      normalizeAttachments(loaded.row.attachments)
        .map((a) => a.path)
        .filter(
          (p) =>
            p.length > 0 &&
            !p.includes("..") &&
            !p.includes("\\") &&
            (!ownerPrefix || p.startsWith(ownerPrefix)),
        ),
    ),
  ];
  if (paths.length === 0) return ok({ ticket_id: id, urls: {}, expires_in: SIGNED_URL_EXPIRES_IN });
  if (!db.storage) return fail("附件存储服务不可用。", 500);

  const { data, error: signErr } = await db.storage
    .from(FEEDBACK_ATTACHMENTS_BUCKET)
    .createSignedUrls(paths, SIGNED_URL_EXPIRES_IN);
  if (signErr) return fail(`生成附件访问链接失败：${signErr.message}`, 502);

  const urls: Record<string, string> = {};
  const failedMap = new Map<string, string>();
  for (const entry of data ?? []) {
    const signed = entry.signedUrl ? entry.signedUrl : entry.signedURL ? entry.signedURL : null;
    const entryPath = typeof entry.path === "string" ? entry.path : "";
    if (entryPath && signed && !entry.error) urls[entryPath] = signed;
    else if (entryPath) failedMap.set(entryPath, entry.error ? String(entry.error) : "missing_signed_url");
  }
  for (const p of paths) {
    if (!Object.prototype.hasOwnProperty.call(urls, p) && !failedMap.has(p)) {
      failedMap.set(p, "missing_signed_url");
    }
  }
  const failed = Array.from(failedMap, ([path, error]) => ({ path, error }));
  if (Object.keys(urls).length === 0) {
    const firstError = failed[0] ? failed[0].error : "unknown_error";
    return { status: 502, body: { error: `生成附件访问链接失败：${firstError}`, failed } };
  }
  return ok({
    ticket_id: id,
    urls,
    ...(failed.length > 0 ? { failed } : {}),
    expires_in: SIGNED_URL_EXPIRES_IN,
  });
}

async function handleFeedbackCreateGitHubIssue(
  db: FeedbackDbClient,
  admin: FeedbackAdminContext,
  payload: Record<string, unknown>,
  env: FeedbackHandlerEnv,
  fetchImpl: typeof fetch,
): Promise<FeedbackHandlerResponse> {
  const id = parsePosInt(payload.id);
  if (!id) return fail("无效的反馈 ID", 400);
  const repo = trimmedStr(payload.repo);
  if (!isAllowedGitHubRepo(repo)) return fail("目标 GitHub 仓库不在允许列表中。", 400);

  return withTicketIssueLock(id, async () => {
    const loaded = await fetchTicketOrError(db, id);
    if ("response" in loaded) return loaded.response;

    const [hydrated] = await hydrateSubmitters(db, [loaded.row]);
    if (hydrated.github_issue_url) {
      return ok({
        ok: true,
        created: false,
        alreadyLinked: true,
        ticket: hydrated,
        message: "该反馈已关联 GitHub Issue。",
      });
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
      let updateQuery = callQueryMethod(
        callQueryMethod(db.from("feedback_tickets"), "update", {
          github_issue_repo: outcome.issueRepo,
          github_issue_number: outcome.issueNumber,
          github_issue_url: outcome.issueUrl,
          updated_at: new Date().toISOString(),
        }),
        "eq",
        "id",
        id,
      );
      if (hasQueryMethod(updateQuery, "is")) {
        updateQuery = callQueryMethod(updateQuery, "is", "github_issue_url", null);
      }
      if (claimValue) {
        updateQuery = callQueryMethod(updateQuery, "eq", "github_issue_repo", claimValue);
      }
      const selectedQuery = callQueryMethod(updateQuery, "select", "*");
      const terminalQuery = hasQueryMethod(selectedQuery, "maybeSingle")
        ? callQueryMethod(selectedQuery, "maybeSingle")
        : callQueryMethod(selectedQuery, "single");
      const res = await awaitQueryResult(terminalQuery);
      updated = res.data;
      updateErr = res.error;
    } catch (err) {
      updateErr = err;
    }

    if (updateErr) {
      const errMessage =
        updateErr instanceof Error
          ? updateErr.message
          : isRecord(updateErr) && typeof updateErr.message === "string"
            ? updateErr.message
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

    const updatedRow = parseFeedbackTicketRow(updated);
    if (!updatedRow) {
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

    const ticket: HydratedFeedbackTicket = {
      ...updatedRow,
      attachments: normalizeAttachments(updatedRow.attachments),
      github_login: hydrated.github_login,
      avatar_url: hydrated.avatar_url,
    };
    return ok({
      ok: true,
      created: true,
      ticket,
      message: `已创建 GitHub Issue ${outcome.issueRepo}#${outcome.issueNumber}。`,
    });
  });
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
    case "feedback.list":
      return handleFeedbackList(db, payload, githubIssuesConfigured);
    case "feedback.update":
      return handleFeedbackUpdate(db, admin, payload);
    case "feedback.attachment_urls":
      return handleFeedbackAttachmentUrls(db, payload);
    case "feedback.create_github_issue":
      return handleFeedbackCreateGitHubIssue(db, admin, payload, env, fetchImpl);
    default:
      return null;
  }
}
