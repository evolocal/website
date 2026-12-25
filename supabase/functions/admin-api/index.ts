// Supabase Edge Function: authenticated GitHub admin gateway for online /admin console.
// Deploy with: supabase functions deploy admin-api --no-verify-jwt
// (JWT, verified auth.identities GitHub provider, and admin_github_accounts whitelist are enforced inside.)

import { createClient } from "jsr:@supabase/supabase-js@2";

import { authenticateGitHubUser, readBoundedBytes } from "../_shared/edge-auth.ts";
import { createLogger, resolveRequestId, serializeError } from "../_shared/logger.ts";
import { dispatchAdminAction, type VerifiedAdmin } from "./handlers.ts";

const MAX_BODY_BYTES = 512 * 1024;
const logger = createLogger("edge:admin-api");

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id",
  "Access-Control-Expose-Headers": "X-Request-Id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(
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

Deno.serve(async (req: Request) => {
  const requestId = resolveRequestId(req.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: { ...CORS_HEADERS, "X-Request-Id": requestId },
    });
  }
  if (req.method !== "POST") {
    log.warn("admin_api_method_not_allowed", {
      method: req.method,
      status: 405,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    log.error("admin_api_not_configured", {
      status: 500,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "server_not_configured" }, 500, requestId);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Validate JWT directly against Supabase Auth (rejects revoked/deleted sessions).
  const auth = await authenticateGitHubUser(req, adminClient);
  if (!auth.ok) {
    log.warn("admin_api_auth_failed", {
      error: auth.error,
      status: auth.status,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: auth.error }, auth.status, requestId);
  }

  // 2. Sync & read verified GitHub identity from auth.identities (never raw_user_meta_data).
  const { data: profile, error: syncErr } = await adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: auth.userId,
  });
  if (syncErr || !profile || typeof profile !== "object") {
    log.warn("admin_api_profile_sync_failed", {
      user_id: auth.userId,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
      error: syncErr ? serializeError(syncErr) : "missing_profile",
    });
    return jsonResponse({ error: "github_profile_sync_failed" }, 403, requestId);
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
    return jsonResponse({ error: "github_identity_incomplete" }, 403, requestId);
  }

  // 3. Enforce immutable github_id whitelist in admin_github_accounts.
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
    return jsonResponse({ error: "admin_lookup_failed" }, 500, requestId);
  }
  if (!adminRow) {
    log.warn("admin_api_forbidden", {
      user_id: auth.userId,
      github_id: p.github_id,
      github_login: p.github_login,
      status: 403,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse(
      {
        error: "admin_forbidden",
        githubId: p.github_id,
        githubLogin: p.github_login,
      },
      403,
      requestId,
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

  // 4. Parse bounded JSON action payload.
  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    log.warn("admin_api_payload_too_large", {
      github_login: verifiedAdmin.githubLogin,
      status: 413,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "payload_too_large", maxBytes: MAX_BODY_BYTES }, 413, requestId);
  }
  if (rawBytes.byteLength === 0) {
    log.warn("admin_api_empty_payload", {
      github_login: verifiedAdmin.githubLogin,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "empty_payload" }, 400, requestId);
  }

  let parsedBody: { action?: unknown; payload?: unknown };
  try {
    parsedBody = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch (err) {
    log.warn("admin_api_invalid_json", {
      github_login: verifiedAdmin.githubLogin,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return jsonResponse({ error: "invalid_json" }, 400, requestId);
  }

  const action = typeof parsedBody.action === "string" ? parsedBody.action.trim() : "";
  if (!action) {
    log.warn("admin_api_missing_action", {
      github_login: verifiedAdmin.githubLogin,
      status: 400,
      elapsed_ms: Date.now() - startedAt,
    });
    return jsonResponse({ error: "missing_action" }, 400, requestId);
  }
  const payload =
    parsedBody.payload && typeof parsedBody.payload === "object" && !Array.isArray(parsedBody.payload)
      ? (parsedBody.payload as Record<string, unknown>)
      : {};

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
    return jsonResponse(result.body, result.status, requestId);
  } catch (err) {
    log.error("admin_api_unhandled_error", {
      action,
      github_login: verifiedAdmin.githubLogin,
      status: 500,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return jsonResponse(
      { error: err instanceof Error ? err.message : "internal_error" },
      500,
      requestId,
    );
  }
});
