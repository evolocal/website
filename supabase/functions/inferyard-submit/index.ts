// Supabase Edge Function: authenticated ingestion gate for InferYard community-submission.v1.
// Deploy with: supabase functions deploy inferyard-submit --no-verify-jwt
// (JWT and GitHub provider identity are verified explicitly inside the handler.)

import { createClient } from "jsr:@supabase/supabase-js@2";

import { createLogger, resolveRequestId } from "../_shared/logger.ts";
import {
  CORS_HEADERS,
  handleSubmitRequest,
  jsonResponse,
  type SubmitAdminClient,
} from "./handler.ts";

const logger = createLogger("edge:inferyard-submit");

Deno.serve(async (req: Request) => {
  const requestId = resolveRequestId(req.headers);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { ...CORS_HEADERS, "X-Request-Id": requestId } });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    logger.error("inferyard_submit_not_configured", { request_id: requestId, status: 500 });
    return jsonResponse({ error: "server_not_configured" }, 500, requestId);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as SubmitAdminClient;

  return handleSubmitRequest(req, { adminClient });
});
