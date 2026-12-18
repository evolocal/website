import {
  authenticateGitHubUser,
  readBoundedBytes,
  type GitHubAuthClient,
} from "../_shared/edge-auth.ts";
import {
  MAX_BODY_BYTES,
  MAX_SUBMISSIONS_PER_HOUR,
  parseCommunitySubmission,
  type ValidSubmission,
} from "./validate.ts";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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

export function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

export async function handleSubmitRequest(
  req: Request,
  deps: SubmitHandlerDeps,
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  // 1. Verify Bearer JWT before allocating request body memory.
  const auth = await authenticateGitHubUser(req, deps.adminClient);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  // 2. Stream-read body with strict byte cap.
  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    return jsonResponse({ error: "payload_too_large", max_bytes: MAX_BODY_BYTES }, 413);
  }
  if (rawBytes.byteLength === 0) {
    return jsonResponse({ error: "empty_payload" }, 400);
  }

  const parseSubmission = deps.parseSubmission ?? parseCommunitySubmission;
  let submission: ValidSubmission;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(rawBytes));
    submission = parseSubmission(parsed);
  } catch (err) {
    const msg =
      err instanceof SyntaxError
        ? "invalid_payload"
        : err instanceof Error
          ? err.message
          : "invalid_payload";
    return jsonResponse({ error: msg }, 400);
  }

  // 3. Ensure profile is synced from verified auth.identities (never raw_user_meta_data).
  const { error: syncErr } = await deps.adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: auth.userId,
  });
  if (syncErr) {
    return jsonResponse({ error: "github_profile_sync_failed" }, 403);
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
  if (ingestErr || !result || typeof result !== "object") {
    console.error("inferyard_submit_ingest_failed", {
      userId: auth.userId,
      error: ingestErr?.message ?? "invalid_rpc_result",
    });
    return jsonResponse({ error: "ingest_failed" }, 500);
  }

  const record = result as Record<string, unknown>;
  const httpStatus = typeof record.http_status === "number" ? record.http_status : 200;
  const { http_status: _ignored, ...publicBody } = record;
  void _ignored;
  return jsonResponse(publicBody, httpStatus);
}
