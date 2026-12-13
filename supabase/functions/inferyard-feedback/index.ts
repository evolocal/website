// Supabase Edge Function: authenticated ingestion gate for feedback-ticket.v1.
// Deploy with: npx supabase functions deploy inferyard-feedback --no-verify-jwt
// (JWT and GitHub provider identity are verified explicitly inside the handler.)

import { createClient } from "jsr:@supabase/supabase-js@2";

import {
  MAX_BODY_BYTES,
  MAX_TICKETS_PER_HOUR,
  parseFeedbackTicket,
  type ValidFeedbackTicket,
} from "./validate.ts";

const DEFAULT_SITE_URL = "https://local-ai.guoxudong.io";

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

async function readBoundedBytes(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  const contentLen = req.headers.get("content-length");
  if (contentLen && Number(contentLen) > maxBytes) {
    return null;
  }
  if (!req.body) return new Uint8Array(0);

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  // Verify Bearer JWT before allocating request body memory.
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "missing_bearer_token" }, 401);
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return jsonResponse({ error: "empty_bearer_token" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "server_not_configured" }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: authErr } = await adminClient.auth.getUser(token);
  if (authErr || !userData?.user) {
    return jsonResponse({ error: "invalid_or_expired_token" }, 401);
  }
  const user = userData.user;
  const hasGitHubIdentity = Boolean(
    user.identities?.some((identity) => identity.provider === "github"),
  );
  if (!hasGitHubIdentity) {
    return jsonResponse({ error: "github_identity_required" }, 403);
  }

  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    return jsonResponse({ error: "payload_too_large", max_bytes: MAX_BODY_BYTES }, 413);
  }
  if (rawBytes.byteLength === 0) {
    return jsonResponse({ error: "empty_payload" }, 400);
  }

  let ticket: ValidFeedbackTicket;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(rawBytes));
    ticket = parseFeedbackTicket(parsed);
  } catch (err) {
    const msg = err instanceof SyntaxError
      ? "invalid_payload"
      : err instanceof Error
        ? err.message
        : "invalid_payload";
    return jsonResponse({ error: msg }, 400);
  }

  const { error: syncErr } = await adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: user.id,
  });
  if (syncErr) {
    return jsonResponse({ error: "github_profile_sync_failed" }, 403);
  }

  const { data: result, error: ingestErr } = await adminClient.rpc("ingest_feedback_ticket", {
    p_user_id: user.id,
    p_payload: ticket,
    p_hourly_limit: MAX_TICKETS_PER_HOUR,
  });
  if (ingestErr || !result || typeof result !== "object") {
    return jsonResponse({ error: "ingest_failed", details: ingestErr?.message ?? "unknown" }, 500);
  }

  const record = result as Record<string, unknown>;
  const httpStatus = typeof record.http_status === "number" ? record.http_status : 200;
  const { http_status: _ignored, ...publicBody } = record;
  void _ignored;

  const ticketId = Number(publicBody.ticket_id);
  if (publicBody.outcome === "created" && Number.isSafeInteger(ticketId) && ticketId > 0) {
    const siteUrl = (Deno.env.get("SITE_URL")?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
    return jsonResponse(
      {
        outcome: "created",
        ticket_id: ticketId,
        status: typeof publicBody.status === "string" ? publicBody.status : "open",
        workspace_url: `${siteUrl}/me#feedback-${ticketId}`,
      },
      httpStatus,
    );
  }

  return jsonResponse(publicBody, httpStatus);
});
