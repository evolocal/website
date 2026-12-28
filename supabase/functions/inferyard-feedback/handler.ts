import { buildPrivilegedCorsHeaders, evaluatePrivilegedOrigin, originNotAllowedResponse } from "../_shared/cors.ts";
import { authenticateGitHubUser, readBoundedBytes, type GitHubAuthClient } from "../_shared/edge-auth.ts";
import { createLogger, resolveRequestId, serializeError, type Logger } from "../_shared/logger.ts";
import {
  FEEDBACK_ATTACHMENTS_BUCKET,
  MAX_FEEDBACK_MULTIPART_BYTES,
  type ScreenshotFileLike,
  type ScreenshotValidationResult,
  type ValidatedScreenshot,
} from "./attachments.ts";
import { MAX_BODY_BYTES, MAX_TICKETS_PER_HOUR } from "./validate.ts";

export { FEEDBACK_ATTACHMENTS_BUCKET, readBoundedBytes };
export type { ScreenshotFileLike, ScreenshotValidationResult, ValidatedScreenshot };

export const DEFAULT_SITE_URL = "https://evolocal.ai";
export const FEEDBACK_CORS_METHODS = "POST, DELETE, OPTIONS";

const logger = createLogger("edge:inferyard-feedback");

interface QueryResult<T = unknown> {
  data: T | null;
  error: { message: string } | null;
}

export interface FeedbackStorageClient {
  from(bucket: string): {
    upload(
      path: string,
      fileBody: Uint8Array,
      options: { contentType: string; upsert: boolean },
    ): PromiseLike<QueryResult<unknown>>;
    remove(paths: string[]): PromiseLike<QueryResult<unknown>>;
  };
}

export interface FeedbackAdminClient extends GitHubAuthClient {
  from(table: string): unknown;
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<QueryResult<unknown>>;
  storage: FeedbackStorageClient;
}

export interface FeedbackHandlerDeps {
  adminClient: FeedbackAdminClient;
  parseTicket: (raw: unknown) => unknown;
  validateScreenshots: (files: readonly ScreenshotFileLike[]) => Promise<ScreenshotValidationResult>;
  extractOwnedPaths: (attachments: unknown, userId: string) => string[];
  siteUrl?: string;
  randomUUID?: () => string;
}

interface RequestContext { requestId: string; startedAt: number; log: Logger; allowedOrigin: string | null; }

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const isValidHttpStatus = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 200 && v <= 599;

async function runQuerySteps(
  initial: unknown,
  steps: ReadonlyArray<readonly [string, ...unknown[]]>,
): Promise<QueryResult<unknown>> {
  let current = initial;
  for (const [method, ...args] of steps) {
    if (!isPlainObject(current) || typeof current[method] !== "function") {
      throw new Error(`Query target missing method ${method}`);
    }
    current = Reflect.apply(current[method], current, args);
  }
  const resolved: unknown = await Promise.resolve(current);
  if (!isPlainObject(resolved)) return { data: null, error: null };
  const rawErr = resolved.error;
  const error =
    rawErr === null || rawErr === undefined
      ? null
      : { message: isPlainObject(rawErr) && typeof rawErr.message === "string" ? rawErr.message : String(rawErr) };
  return { data: "data" in resolved ? resolved.data : null, error };
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value === "string" && /^[1-9]\d*$/.test(value.trim())) {
    const id = Number(value.trim());
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  return null;
}

export function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  requestId?: string,
  allowedOrigin: string | null = null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildPrivilegedCorsHeaders(allowedOrigin, FEEDBACK_CORS_METHODS),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      ...(requestId ? { "X-Request-Id": requestId } : {}),
    },
  });
}

function rejectWithLog(
  ctx: RequestContext,
  event: string,
  status: number,
  body: Record<string, unknown>,
  extra?: Record<string, unknown>,
): Response {
  ctx.log.warn(event, {
    status,
    error: body.error,
    elapsed_ms: Date.now() - ctx.startedAt,
    ...extra,
  });
  return jsonResponse(body, status, ctx.requestId, ctx.allowedOrigin);
}

function parseTicketJson(
  rawText: string,
  parseTicket: (raw: unknown) => unknown,
  ctx: RequestContext,
): { ticket: unknown } | { response: Response } {
  try {
    return { ticket: parseTicket(JSON.parse(rawText)) };
  } catch (err) {
    const msg =
      err instanceof SyntaxError
        ? "invalid_payload"
        : err instanceof Error
          ? err.message
          : "invalid_payload";
    return { response: rejectWithLog(ctx, "inferyard_feedback_invalid_payload", 400, { error: msg }) };
  }
}

async function parsePostSubmission(
  req: Request,
  deps: FeedbackHandlerDeps,
  ctx: RequestContext,
): Promise<{ ticket: unknown; screenshots: ValidatedScreenshot[] } | { response: Response }> {
  const rawContentType = req.headers.get("content-type") ?? "";
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const fail = (event: string, status: number, body: Record<string, unknown>, extra?: Record<string, unknown>) => ({
    response: rejectWithLog(ctx, event, status, body, extra),
  });

  if (mediaType === "multipart/form-data") {
    const rawBytes = await readBoundedBytes(req, MAX_FEEDBACK_MULTIPART_BYTES);
    if (rawBytes === null) {
      return fail("inferyard_feedback_payload_too_large", 413, {
        error: "payload_too_large",
        max_bytes: MAX_FEEDBACK_MULTIPART_BYTES,
      });
    }

    let formData: FormData;
    try {
      formData = await new Response(rawBytes, { headers: { "content-type": rawContentType } }).formData();
    } catch {
      return fail("inferyard_feedback_invalid_multipart", 400, { error: "invalid_multipart_payload" });
    }

    const payloadEntry = formData.get("payload");
    if (typeof payloadEntry !== "string") {
      return fail("inferyard_feedback_invalid_multipart", 400, { error: "invalid_multipart_payload" }, { reason: "missing_payload_field" });
    }
    const payloadBytes = new TextEncoder().encode(payloadEntry);
    if (payloadBytes.byteLength > MAX_BODY_BYTES) {
      return fail("inferyard_feedback_payload_too_large", 413, { error: "payload_too_large", max_bytes: MAX_BODY_BYTES });
    }
    if (payloadBytes.byteLength === 0) {
      return fail("inferyard_feedback_empty_payload", 400, { error: "empty_payload" });
    }

    const parsedTicket = parseTicketJson(payloadEntry, deps.parseTicket, ctx);
    if ("response" in parsedTicket) return parsedTicket;

    const files: ScreenshotFileLike[] = [];
    for (const entry of formData.getAll("screenshots")) {
      if (typeof entry === "string") {
        return fail("inferyard_feedback_invalid_multipart", 400, { error: "invalid_multipart_payload" }, { reason: "non_file_screenshot" });
      }
      files.push(entry);
    }

    const validated = await deps.validateScreenshots(files);
    if (!validated.ok) {
      const errBody: Record<string, unknown> = { error: validated.error };
      if (validated.max_bytes !== undefined) errBody.max_bytes = validated.max_bytes;
      if (validated.max_count !== undefined) errBody.max_count = validated.max_count;
      return fail("inferyard_feedback_invalid_screenshots", validated.status, errBody);
    }

    return { ticket: parsedTicket.ticket, screenshots: validated.screenshots };
  }

  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    return fail("inferyard_feedback_payload_too_large", 413, { error: "payload_too_large", max_bytes: MAX_BODY_BYTES });
  }
  if (rawBytes.byteLength === 0) return fail("inferyard_feedback_empty_payload", 400, { error: "empty_payload" });

  let rawText: string;
  try {
    rawText = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
  } catch {
    return fail("inferyard_feedback_invalid_utf8", 400, { error: "invalid_utf8" });
  }

  const parsedTicket = parseTicketJson(rawText, deps.parseTicket, ctx);
  if ("response" in parsedTicket) return parsedTicket;
  return { ticket: parsedTicket.ticket, screenshots: [] };
}

async function rollbackTicketAndUploads(
  adminClient: FeedbackAdminClient,
  userId: string,
  ticketId: number,
  attemptedPaths: string[],
): Promise<{ storageCleaned: boolean; ticketRolledBack: boolean }> {
  let storageCleaned = true;
  if (attemptedPaths.length > 0) {
    try {
      const { error } = await adminClient.storage
        .from(FEEDBACK_ATTACHMENTS_BUCKET)
        .remove(attemptedPaths);
      if (error) storageCleaned = false;
    } catch {
      storageCleaned = false;
    }
  }

  let ticketRolledBack = false;
  try {
    const { data, error } = await adminClient.rpc("rollback_feedback_ticket", {
      p_user_id: userId,
      p_ticket_id: ticketId,
    });
    ticketRolledBack = !error && data === true;
  } catch {
    ticketRolledBack = false;
  }

  return { storageCleaned, ticketRolledBack };
}

async function handlePostFeedback(
  req: Request,
  userId: string,
  deps: FeedbackHandlerDeps,
  ctx: RequestContext,
): Promise<Response> {
  const { adminClient } = deps;
  const parsed = await parsePostSubmission(req, deps, ctx);
  if ("response" in parsed) return parsed.response;

  const { error: syncErr } = await adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: userId,
  });
  if (syncErr) {
    return rejectWithLog(ctx, "inferyard_feedback_profile_sync_failed", 403, { error: "github_profile_sync_failed" }, {
      userId,
      error: serializeError(syncErr),
    });
  }

  const failIngest = (err: unknown) => {
    ctx.log.error("inferyard_feedback_ingest_failed", {
      userId,
      status: 500,
      elapsed_ms: Date.now() - ctx.startedAt,
      error: serializeError(err),
    });
    return jsonResponse({ error: "ingest_failed" }, 500, ctx.requestId, ctx.allowedOrigin);
  };

  const { data: result, error: ingestErr } = await adminClient.rpc("ingest_feedback_ticket", {
    p_user_id: userId,
    p_payload: parsed.ticket,
    p_hourly_limit: MAX_TICKETS_PER_HOUR,
  });
  if (ingestErr || !isPlainObject(result) || !isValidHttpStatus(result.http_status)) {
    return failIngest(ingestErr ?? new Error("invalid_rpc_result"));
  }

  const httpStatus = result.http_status;
  const { http_status: _ignored, ...publicBody } = result;
  void _ignored;

  if (publicBody.outcome !== "created") {
    if (httpStatus < 400 && parsed.screenshots.length > 0) {
      return failIngest(new Error("unexpected_rpc_outcome"));
    }
    if (httpStatus >= 400) {
      ctx.log.warn("inferyard_feedback_rejected", {
        userId,
        status: httpStatus,
        outcome: publicBody.outcome,
        error: publicBody.error,
        elapsed_ms: Date.now() - ctx.startedAt,
      });
    }
    return jsonResponse(publicBody, httpStatus, ctx.requestId, ctx.allowedOrigin);
  }

  const ticketId = parsePositiveInt(publicBody.ticket_id);
  if (ticketId === null) {
    return failIngest(new Error("invalid_rpc_ticket_id"));
  }

  const attemptedPaths: string[] = [];
  const storedAttachments: Array<Record<string, unknown>> = [];
  const makeUuid = deps.randomUUID ?? (() => crypto.randomUUID());

  if (parsed.screenshots.length > 0) {
    try {
      const bucket = adminClient.storage.from(FEEDBACK_ATTACHMENTS_BUCKET);
      for (const shot of parsed.screenshots) {
        const objectPath = `${userId}/${ticketId}/${makeUuid()}.${shot.ext}`;
        attemptedPaths.push(objectPath);
        const { error: uploadErr } = await bucket.upload(objectPath, shot.bytes, {
          contentType: shot.content_type,
          upsert: false,
        });
        if (uploadErr) throw new Error(uploadErr.message);
        storedAttachments.push({
          path: objectPath,
          filename: shot.filename,
          content_type: shot.content_type,
          size_bytes: shot.size_bytes,
          width: shot.width,
          height: shot.height,
        });
      }

      const updateRes = await runQuerySteps(adminClient.from("feedback_tickets"), [
        ["update", { attachments: storedAttachments }],
        ["eq", "id", ticketId],
        ["eq", "user_id", userId],
        ["select", "id"],
      ]);
      if (updateRes.error || !Array.isArray(updateRes.data) || updateRes.data.length === 0) {
        throw new Error(updateRes.error?.message ?? "ticket_attachment_update_failed");
      }
    } catch (uploadErr) {
      const { storageCleaned, ticketRolledBack } = await rollbackTicketAndUploads(
        adminClient,
        userId,
        ticketId,
        attemptedPaths,
      );
      if (ticketRolledBack && storageCleaned) {
        ctx.log.warn("inferyard_feedback_upload_rolled_back", {
          userId,
          ticketId,
          status: 500,
          elapsed_ms: Date.now() - ctx.startedAt,
          error: serializeError(uploadErr),
        });
        return jsonResponse({ error: "screenshot_upload_failed", rolled_back: true }, 500, ctx.requestId, ctx.allowedOrigin);
      }
      ctx.log.error("inferyard_feedback_rollback_incomplete", {
        userId,
        ticketId,
        ticketRolledBack,
        storageCleaned,
        status: 500,
        elapsed_ms: Date.now() - ctx.startedAt,
        error: serializeError(uploadErr),
      });
      return jsonResponse(
        {
          error: "screenshot_upload_incomplete",
          ticket_id: ticketId,
          rolled_back: ticketRolledBack,
        },
        500,
        ctx.requestId,
        ctx.allowedOrigin,
      );
    }
  }

  const siteUrl = (deps.siteUrl?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  return jsonResponse(
    {
      outcome: "created",
      ticket_id: ticketId,
      status: typeof publicBody.status === "string" ? publicBody.status : "open",
      workspace_url: `${siteUrl}/me#feedback-${ticketId}`,
      attachments_count: storedAttachments.length,
    },
    httpStatus,
    ctx.requestId,
    ctx.allowedOrigin,
  );
}

async function handleDeleteFeedback(
  req: Request,
  userId: string,
  deps: FeedbackHandlerDeps,
  ctx: RequestContext,
): Promise<Response> {
  const { adminClient } = deps;
  const ticketId = parsePositiveInt(new URL(req.url).searchParams.get("id"));
  if (!ticketId) {
    return rejectWithLog(ctx, "inferyard_feedback_invalid_ticket_id", 400, { error: "invalid_ticket_id" }, { userId });
  }

  const failDelete = (stage: string, status: number, errorCode: string, err: unknown) => {
    ctx.log.error("inferyard_feedback_delete_failed", {
      userId,
      ticketId,
      stage,
      status,
      elapsed_ms: Date.now() - ctx.startedAt,
      error: serializeError(err),
    });
    return jsonResponse({ error: errorCode }, status, ctx.requestId, ctx.allowedOrigin);
  };

  const lookupRes = await runQuerySteps(adminClient.from("feedback_tickets"), [
    ["select", "id, user_id, attachments"],
    ["eq", "id", ticketId],
    ["eq", "user_id", userId],
    ["maybeSingle"],
  ]);

  if (lookupRes.error) return failDelete("lookup", 500, "ticket_lookup_failed", lookupRes.error);
  if (!isPlainObject(lookupRes.data)) {
    return jsonResponse({ error: "ticket_not_found" }, 404, ctx.requestId, ctx.allowedOrigin);
  }

  const ownedPaths = deps.extractOwnedPaths(lookupRes.data.attachments, userId);
  if (ownedPaths.length > 0) {
    const { error: removeErr } = await adminClient.storage
      .from(FEEDBACK_ATTACHMENTS_BUCKET)
      .remove(ownedPaths);
    if (removeErr) return failDelete("attachment_cleanup", 502, "attachment_cleanup_failed", removeErr);
  }

  const deleteRes = await runQuerySteps(adminClient.from("feedback_tickets"), [
    ["delete"],
    ["eq", "id", ticketId],
    ["eq", "user_id", userId],
    ["select", "id"],
  ]);
  if (deleteRes.error) return failDelete("delete", 500, "ticket_delete_failed", deleteRes.error);
  if (!Array.isArray(deleteRes.data) || deleteRes.data.length === 0) {
    return jsonResponse({ error: "ticket_not_found" }, 404, ctx.requestId, ctx.allowedOrigin);
  }

  return jsonResponse({ outcome: "deleted", ticket_id: ticketId }, 200, ctx.requestId, ctx.allowedOrigin);
}

export async function handleFeedbackRequest(
  req: Request,
  deps: FeedbackHandlerDeps,
): Promise<Response> {
  const requestId = resolveRequestId(req.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });
  const originCheck = evaluatePrivilegedOrigin(req, deps.siteUrl);
  if (!originCheck.allowed) {
    log.warn("inferyard_feedback_origin_rejected", {
      origin: originCheck.origin,
      method: req.method,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
    });
    return originNotAllowedResponse(requestId);
  }
  const ctx: RequestContext = { requestId, startedAt, log, allowedOrigin: originCheck.origin };

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: { ...buildPrivilegedCorsHeaders(ctx.allowedOrigin, FEEDBACK_CORS_METHODS), "X-Request-Id": requestId },
    });
  }
  if (req.method !== "POST" && req.method !== "DELETE") {
    return rejectWithLog(ctx, "inferyard_feedback_method_not_allowed", 405, { error: "method_not_allowed" }, { method: req.method });
  }

  const auth = await authenticateGitHubUser(req, deps.adminClient);
  if (!auth.ok) {
    return rejectWithLog(ctx, "inferyard_feedback_auth_failed", auth.status, { error: auth.error });
  }

  if (req.method === "DELETE") {
    return handleDeleteFeedback(req, auth.userId, deps, ctx);
  }
  return handlePostFeedback(req, auth.userId, deps, ctx);
}
