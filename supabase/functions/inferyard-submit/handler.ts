import {
  authenticateGitHubUser,
  readBoundedBytes,
  type GitHubAuthClient,
} from "../_shared/edge-auth.ts";
import { createLogger, resolveRequestId, serializeError } from "../_shared/logger.ts";
import {
  MAX_BODY_BYTES,
  MAX_SUBMISSIONS_PER_HOUR,
  parseCommunitySubmission,
  type ValidSubmission,
} from "./validate.ts";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id",
  "Access-Control-Expose-Headers": "X-Request-Id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const logger = createLogger("edge:inferyard-submit");

interface RpcResult<T = unknown> {
  data: T | null;
  error: { message: string } | null;
}

export interface SubmitAdminClient extends GitHubAuthClient {
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<RpcResult<unknown>>;
}

export interface SubmitHandlerDeps {
  adminClient: SubmitAdminClient;
  parseSubmission?: (raw: unknown) => ValidSubmission;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidHttpStatus(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 200 && value <= 599;
}

export function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  requestId?: string,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      ...(requestId ? { "X-Request-Id": requestId } : {}),
    },
  });
}

export async function handleSubmitRequest(
  req: Request,
  deps: SubmitHandlerDeps,
): Promise<Response> {
  const requestId = resolveRequestId(req.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: { ...CORS_HEADERS, "X-Request-Id": requestId },
    });
  }
  if (req.method !== "POST") {
    log.warn("inferyard_submit_method_not_allowed", {
      method: req.method,
      status: 405,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId);
  }

  // 1. Verify Bearer JWT before allocating request body memory.
  const auth = await authenticateGitHubUser(req, deps.adminClient);
  if (!auth.ok) {
    log.warn("inferyard_submit_auth_failed", {
      error: auth.error,
      status: auth.status,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: auth.error }, auth.status, requestId);
  }

  // 2. Stream-read body with strict byte cap.
  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    log.warn("inferyard_submit_payload_too_large", {
      userId: auth.userId,
      status: 413,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "payload_too_large", max_bytes: MAX_BODY_BYTES }, 413, requestId);
  }
  if (rawBytes.byteLength === 0) {
    log.warn("inferyard_submit_empty_payload", {
      userId: auth.userId,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "empty_payload" }, 400, requestId);
  }

  let rawText: string;
  try {
    rawText = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
  } catch {
    log.warn("inferyard_submit_invalid_utf8", {
      userId: auth.userId,
      status: 400,
      error: "invalid_utf8",
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "invalid_utf8" }, 400, requestId);
  }

  const parseSubmission = deps.parseSubmission ?? parseCommunitySubmission;
  let submission: ValidSubmission;
  try {
    const parsed = JSON.parse(rawText);
    submission = parseSubmission(parsed);
  } catch (err) {
    const msg =
      err instanceof SyntaxError
        ? "invalid_payload"
        : err instanceof Error
          ? err.message
          : "invalid_payload";
    log.warn("inferyard_submit_invalid_payload", {
      userId: auth.userId,
      status: 400,
      error: msg,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: msg }, 400, requestId);
  }

  // 3. Ensure profile is synced from verified auth.identities (never raw_user_meta_data).
  const { error: syncErr } = await deps.adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: auth.userId,
  });
  if (syncErr) {
    log.warn("inferyard_submit_profile_sync_failed", {
      userId: auth.userId,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(syncErr),
    });
    return jsonResponse({ error: "github_profile_sync_failed" }, 403, requestId);
  }

  // 4. Atomic per-account rate limit, idempotency, no-resurrection, and insert inside DB.
  const { data: result, error: ingestErr } = await deps.adminClient.rpc(
    "ingest_benchmark_submission",
    {
      p_user_id: auth.userId,
      p_payload: submission,
      p_hourly_limit: MAX_SUBMISSIONS_PER_HOUR,
    },
  );
  if (ingestErr || !isPlainObject(result) || !isValidHttpStatus(result.http_status)) {
    log.error("inferyard_submit_ingest_failed", {
      userId: auth.userId,
      status: 500,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(ingestErr ?? new Error("invalid_rpc_result")),
    });
    return jsonResponse({ error: "ingest_failed" }, 500, requestId);
  }

  const httpStatus = result.http_status;
  const { http_status: _ignored, ...publicBody } = result;
  void _ignored;

  const elapsedMs = Date.now() - startedAt;
  if (httpStatus >= 500) {
    log.error("inferyard_submit_failed", {
      userId: auth.userId,
      status: httpStatus,
      outcome: publicBody.outcome,
      error: publicBody.error,
      elapsed_ms: elapsedMs,
    });
  } else if (httpStatus >= 400) {
    log.warn("inferyard_submit_rejected", {
      userId: auth.userId,
      status: httpStatus,
      outcome: publicBody.outcome,
      error: publicBody.error,
      elapsed_ms: elapsedMs,
    });
  }
  return jsonResponse(publicBody, httpStatus, requestId);
}
