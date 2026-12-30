import {
  buildPrivilegedCorsHeaders,
  evaluatePrivilegedOrigin,
  originNotAllowedResponse,
} from "../_shared/cors.ts";
import {
  authenticateGitHubUser,
  readBoundedBytes,
  type GitHubAuthClient,
} from "../_shared/edge-auth.ts";
import { createLogger, resolveRequestId, serializeError } from "../_shared/logger.ts";
import { getCachedSecuritySnapshot, matchBlockedSubmission } from "./security.ts";
import {
  MAX_BODY_BYTES,
  MAX_SUBMISSIONS_PER_HOUR,
  parseCommunitySubmission,
  type ValidSubmission,
} from "./validate.ts";

export const SUBMIT_CORS_METHODS = "POST, OPTIONS";

const logger = createLogger("edge:inferyard-submit");

interface RpcResult<T = unknown> {
  data: T | null;
  error: { message: string } | null;
}

export interface SubmitAdminClient extends GitHubAuthClient {
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<RpcResult<unknown>>;
}

export interface SubmitHandlerSecurityDeps {
  fetchImpl?: typeof fetch;
  catalogBundleUrl?: string;
  securityPolicyTimeoutMs?: number;
}

export interface SubmitHandlerRuntimeDeps {
  parseSubmission?: (raw: unknown) => ValidSubmission;
  now?: () => number;
  siteUrl?: string;
}

export interface SubmitHandlerDeps
  extends SubmitHandlerSecurityDeps,
    SubmitHandlerRuntimeDeps {
  adminClient: SubmitAdminClient;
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
  allowedOrigin: string | null = null,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildPrivilegedCorsHeaders(allowedOrigin, SUBMIT_CORS_METHODS),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      ...(requestId ? { "X-Request-Id": requestId } : {}),
      ...extraHeaders,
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
  const originCheck = evaluatePrivilegedOrigin(req, deps.siteUrl);
  if (!originCheck.allowed) {
    log.warn("inferyard_submit_origin_rejected", {
      origin: originCheck.origin,
      method: req.method,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
    });
    return originNotAllowedResponse(requestId);
  }
  const allowedOrigin = originCheck.origin;
  const reply = (
    body: Record<string, unknown>,
    status = 200,
    extraHeaders?: Record<string, string>,
  ) => jsonResponse(body, status, requestId, allowedOrigin, extraHeaders);

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        ...buildPrivilegedCorsHeaders(allowedOrigin, SUBMIT_CORS_METHODS),
        "X-Request-Id": requestId,
      },
    });
  }
  if (req.method !== "POST") {
    log.warn("inferyard_submit_method_not_allowed", {
      method: req.method,
      status: 405,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "method_not_allowed" }, 405);
  }

  const auth = await authenticateGitHubUser(req, deps.adminClient);
  if (!auth.ok) {
    log.warn("inferyard_submit_auth_failed", {
      error: auth.error,
      status: auth.status,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: auth.error }, auth.status);
  }

  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    log.warn("inferyard_submit_payload_too_large", {
      userId: auth.userId,
      status: 413,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "payload_too_large", max_bytes: MAX_BODY_BYTES }, 413);
  }
  if (rawBytes.byteLength === 0) {
    log.warn("inferyard_submit_empty_payload", {
      userId: auth.userId,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "empty_payload" }, 400);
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
    return reply({ error: "invalid_utf8" }, 400);
  }

  const parseSubmission = deps.parseSubmission ?? parseCommunitySubmission;
  let parsedRaw: unknown;
  let submission: ValidSubmission;
  try {
    parsedRaw = JSON.parse(rawText);
    submission = parseSubmission(parsedRaw);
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
    return reply({ error: msg }, 400);
  }

  const securityResolution = await getCachedSecuritySnapshot({
    fetchImpl: deps.fetchImpl,
    catalogBundleUrl: deps.catalogBundleUrl,
    timeoutMs: deps.securityPolicyTimeoutMs,
    now: deps.now,
    logger: log,
  });
  if (!securityResolution.ok) {
    log.error("inferyard_submit_security_policy_unavailable", {
      userId: auth.userId,
      status: 503,
      reason: securityResolution.reason,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply(
      {
        error: "security_policy_unavailable",
        retryable: true,
      },
      503,
      { "Retry-After": "30" },
    );
  }
  const rawObj = isPlainObject(parsedRaw) ? parsedRaw : null;
  const optRawList = (...keys: string[]): string[] =>
    keys.flatMap((key) => (rawObj && typeof rawObj[key] === "string" ? [rawObj[key]] : []));
  const blockedAdvisory = matchBlockedSubmission(securityResolution.snapshot, {
    artifact_id: submission.artifact_id,
    model_source_ref: submission.model_source_ref,
    model_title: submission.model_title,
    model_publisher: submission.model_publisher,
    file_hashes: optRawList("artifact_sha256", "file_sha256"),
    template_hashes: optRawList("template_sha256"),
    revisions: optRawList("model_revision"),
    platforms: optRawList("platform"),
  });
  if (blockedAdvisory) {
    log.warn("inferyard_submit_blocked_model_security", {
      userId: auth.userId,
      status: 400,
      advisory_id: blockedAdvisory.id,
      artifact_id: submission.artifact_id,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply(
      {
        error: "blocked_model_security",
        advisory_id: blockedAdvisory.id,
        summary: blockedAdvisory.summary,
        reference_url: blockedAdvisory.reference_url ?? null,
      },
      400,
    );
  }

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
    return reply({ error: "github_profile_sync_failed" }, 403);
  }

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
    return reply({ error: "ingest_failed" }, 500);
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
  return reply(publicBody, httpStatus);
}
