import { createClient } from "jsr:@supabase/supabase-js@2";

import {
  buildPrivilegedCorsHeaders,
  evaluatePrivilegedOrigin,
  originNotAllowedResponse,
} from "../_shared/cors.ts";
import { authenticateGitHubUser, readBoundedBytes } from "../_shared/edge-auth.ts";
import { createLogger, resolveRequestId, serializeError } from "../_shared/logger.ts";
import { dispatchAdminAction, type VerifiedAdmin } from "./handlers.ts";

const MAX_BODY_BYTES = 512 * 1024;
const ADMIN_CORS_METHODS = "POST, OPTIONS";
const logger = createLogger("edge:admin-api");

export type ParsedAdminActionBody =
  | { ok: true; action: string; payload: Record<string, unknown> }
  | {
      ok: false;
      error: "invalid_utf8" | "invalid_json" | "missing_action" | "invalid_payload";
      event: string;
      cause?: unknown;
    };

export function parseAdminActionBody(rawBytes: Uint8Array): ParsedAdminActionBody {
  let rawText: string;
  try {
    rawText = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
  } catch (err) {
    return { ok: false, error: "invalid_utf8", event: "admin_api_invalid_utf8", cause: err };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawText);
  } catch (err) {
    return { ok: false, error: "invalid_json", event: "admin_api_invalid_json", cause: err };
  }

  if (parsedRaw === null || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
    return { ok: false, error: "invalid_json", event: "admin_api_invalid_json" };
  }

  const parsedBody = parsedRaw as { action?: unknown; payload?: unknown };
  const action = typeof parsedBody.action === "string" ? parsedBody.action.trim() : "";
  if (!action) {
    return { ok: false, error: "missing_action", event: "admin_api_missing_action" };
  }

  if (parsedBody.payload === undefined) {
    return { ok: true, action, payload: {} };
  }
  if (
    parsedBody.payload === null ||
    typeof parsedBody.payload !== "object" ||
    Array.isArray(parsedBody.payload)
  ) {
    return { ok: false, error: "invalid_payload", event: "admin_api_invalid_payload" };
  }
  return { ok: true, action, payload: parsedBody.payload as Record<string, unknown> };
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  requestId?: string,
  allowedOrigin: string | null = null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildPrivilegedCorsHeaders(allowedOrigin, ADMIN_CORS_METHODS),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      ...(requestId ? { "X-Request-Id": requestId } : {}),
    },
  });
}

export async function handleAdminRequest(
  req: Request,
  options?: { siteUrl?: string },
): Promise<Response> {
  const requestId = resolveRequestId(req.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });
  const siteUrl =
    options?.siteUrl ??
    (typeof Deno !== "undefined" ? Deno.env.get("SITE_URL") ?? undefined : undefined);
  const originCheck = evaluatePrivilegedOrigin(req, siteUrl);
  if (!originCheck.allowed) {
    log.warn("admin_api_origin_rejected", {
      origin: originCheck.origin,
      method: req.method,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
    });
    return originNotAllowedResponse(requestId);
  }
  const allowedOrigin = originCheck.origin;
  const reply = (body: Record<string, unknown>, status = 200) =>
    jsonResponse(body, status, requestId, allowedOrigin);

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        ...buildPrivilegedCorsHeaders(allowedOrigin, ADMIN_CORS_METHODS),
        "X-Request-Id": requestId,
      },
    });
  }
  if (req.method !== "POST") {
    log.warn("admin_api_method_not_allowed", {
      method: req.method,
      status: 405,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "method_not_allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    log.error("admin_api_not_configured", {
      status: 500,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "server_not_configured" }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const auth = await authenticateGitHubUser(req, adminClient);
  if (!auth.ok) {
    log.warn("admin_api_auth_failed", {
      error: auth.error,
      status: auth.status,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: auth.error }, auth.status);
  }

  const { data: profile, error: syncErr } = await adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: auth.userId,
  });
  if (syncErr || !profile || typeof profile !== "object" || Array.isArray(profile)) {
    log.warn("admin_api_profile_sync_failed", {
      user_id: auth.userId,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
      error: syncErr ? serializeError(syncErr) : "missing_profile",
    });
    return reply({ error: "github_profile_sync_failed" }, 403);
  }
  const p = profile as {
    github_id?: string;
    github_login?: string;
    display_name?: string;
    avatar_url?: string;
  };
  if (!p.github_id || !p.github_login) {
    log.warn("admin_api_identity_incomplete", {
      user_id: auth.userId,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "github_identity_incomplete" }, 403);
  }

  const { data: adminRow, error: adminErr } = await adminClient
    .from("admin_github_accounts")
    .select("id, github_id, github_login, enabled")
    .eq("github_id", p.github_id)
    .eq("enabled", true)
    .maybeSingle();

  if (adminErr) {
    log.error("admin_api_whitelist_lookup_failed", {
      user_id: auth.userId,
      github_id: p.github_id,
      github_login: p.github_login,
      status: 500,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(adminErr),
    });
    return reply({ error: "admin_lookup_failed" }, 500);
  }
  if (!adminRow) {
    log.warn("admin_api_forbidden", {
      user_id: auth.userId,
      github_id: p.github_id,
      github_login: p.github_login,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply(
      {
        error: "admin_forbidden",
        githubId: p.github_id,
        githubLogin: p.github_login,
      },
      403,
    );
  }

  if (adminRow.github_login !== p.github_login) {
    await adminClient
      .from("admin_github_accounts")
      .update({ github_login: p.github_login, updated_at: new Date().toISOString() })
      .eq("id", adminRow.id);
  }

  const verifiedAdmin: VerifiedAdmin = {
    userId: auth.userId,
    githubId: p.github_id,
    githubLogin: p.github_login,
    displayName: p.display_name ?? p.github_login,
    avatarUrl: p.avatar_url ?? "",
  };

  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    log.warn("admin_api_payload_too_large", {
      github_login: verifiedAdmin.githubLogin,
      status: 413,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "payload_too_large", maxBytes: MAX_BODY_BYTES }, 413);
  }
  if (rawBytes.byteLength === 0) {
    log.warn("admin_api_empty_payload", {
      github_login: verifiedAdmin.githubLogin,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
    });
    return reply({ error: "empty_payload" }, 400);
  }

  const parsed = parseAdminActionBody(rawBytes);
  if (!parsed.ok) {
    log.warn(parsed.event, {
      github_login: verifiedAdmin.githubLogin,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
      ...(parsed.cause !== undefined ? { error: serializeError(parsed.cause) } : {}),
    });
    return reply({ error: parsed.error }, 400);
  }

  const { action, payload } = parsed;

  try {
    const result = await dispatchAdminAction(adminClient, verifiedAdmin, action, payload);
    const elapsedMs = Date.now() - startedAt;
    if (result.status >= 500) {
      log.error("admin_api_action_failed", {
        action,
        github_login: verifiedAdmin.githubLogin,
        status: result.status,
        error: result.body.error,
        elapsed_ms: elapsedMs,
      });
    } else if (result.status >= 400) {
      log.warn("admin_api_action_rejected", {
        action,
        github_login: verifiedAdmin.githubLogin,
        status: result.status,
        error: result.body.error,
        elapsed_ms: elapsedMs,
      });
    } else {
      log.info("admin_api_action_completed", {
        action,
        github_login: verifiedAdmin.githubLogin,
        status: result.status,
        elapsed_ms: elapsedMs,
      });
    }
    return reply(result.body, result.status);
  } catch (err) {
    log.error("admin_api_unhandled_error", {
      action,
      github_login: verifiedAdmin.githubLogin,
      status: 500,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return reply(
      { error: err instanceof Error ? err.message : "internal_error" },
      500,
    );
  }
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") {
  Deno.serve((req: Request) => handleAdminRequest(req));
}
