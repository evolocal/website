// Supabase Edge Function: authenticated GitHub admin gateway for online /admin console.
// Deploy with: supabase functions deploy admin-api --no-verify-jwt
// (JWT, verified auth.identities GitHub provider, and admin_github_accounts whitelist are enforced inside.)

import { createClient } from "jsr:@supabase/supabase-js@2";

import { authenticateGitHubUser, readBoundedBytes } from "../_shared/edge-auth.ts";
import { dispatchAdminAction, type VerifiedAdmin } from "./handlers.ts";

const MAX_BODY_BYTES = 512 * 1024;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "server_not_configured" }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Validate JWT directly against Supabase Auth (rejects revoked/deleted sessions).
  const auth = await authenticateGitHubUser(req, adminClient);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  // 2. Sync & read verified GitHub identity from auth.identities (never raw_user_meta_data).
  const { data: profile, error: syncErr } = await adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: auth.userId,
  });
  if (syncErr || !profile || typeof profile !== "object") {
    return jsonResponse({ error: "github_profile_sync_failed" }, 403);
  }
  const p = profile as {
    github_id?: string;
    github_login?: string;
    display_name?: string;
    avatar_url?: string;
  };
  if (!p.github_id || !p.github_login) {
    return jsonResponse({ error: "github_identity_incomplete" }, 403);
  }

  // 3. Enforce immutable github_id whitelist in admin_github_accounts.
  const { data: adminRow, error: adminErr } = await adminClient
    .from("admin_github_accounts")
    .select("id, github_id, github_login, enabled")
    .eq("github_id", p.github_id)
    .eq("enabled", true)
    .maybeSingle();

  if (adminErr) {
    return jsonResponse({ error: "admin_lookup_failed" }, 500);
  }
  if (!adminRow) {
    return jsonResponse(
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

  // 4. Parse bounded JSON action payload.
  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    return jsonResponse({ error: "payload_too_large", maxBytes: MAX_BODY_BYTES }, 413);
  }
  if (rawBytes.byteLength === 0) {
    return jsonResponse({ error: "empty_payload" }, 400);
  }

  let parsedBody: { action?: unknown; payload?: unknown };
  try {
    parsedBody = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }

  const action = typeof parsedBody.action === "string" ? parsedBody.action.trim() : "";
  if (!action) {
    return jsonResponse({ error: "missing_action" }, 400);
  }
  const payload =
    parsedBody.payload && typeof parsedBody.payload === "object" && !Array.isArray(parsedBody.payload)
      ? (parsedBody.payload as Record<string, unknown>)
      : {};

  try {
    const result = await dispatchAdminAction(adminClient, verifiedAdmin, action, payload);
    return jsonResponse(result.body, result.status);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "internal_error" },
      500,
    );
  }
});
