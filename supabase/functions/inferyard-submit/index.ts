import { createClient } from "jsr:@supabase/supabase-js@2";

import {
  buildPrivilegedCorsHeaders,
  evaluatePrivilegedOrigin,
  originNotAllowedResponse,
} from "../_shared/cors.ts";
import { createLogger, resolveRequestId } from "../_shared/logger.ts";
import {
  SUBMIT_CORS_METHODS,
  handleSubmitRequest,
  jsonResponse,
  type SubmitAdminClient,
} from "./handler.ts";

const logger = createLogger("edge:inferyard-submit");

Deno.serve(async (req: Request) => {
  const requestId = resolveRequestId(req.headers);
  const siteUrl = Deno.env.get("SITE_URL") ?? undefined;
  const originCheck = evaluatePrivilegedOrigin(req, siteUrl);
  if (!originCheck.allowed) {
    logger.warn("inferyard_submit_origin_rejected", {
      request_id: requestId,
      origin: originCheck.origin,
      method: req.method,
      status: 403,
    });
    return originNotAllowedResponse(requestId);
  }
  const allowedOrigin = originCheck.origin;

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        ...buildPrivilegedCorsHeaders(allowedOrigin, SUBMIT_CORS_METHODS),
        "X-Request-Id": requestId,
      },
    });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId, allowedOrigin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    logger.error("inferyard_submit_not_configured", { request_id: requestId, status: 500 });
    return jsonResponse({ error: "server_not_configured" }, 500, requestId, allowedOrigin);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient: SubmitAdminClient = {
    auth: {
      getUser: (token) => supabase.auth.getUser(token),
    },
    rpc: (fn, params) => supabase.rpc(fn, params),
  };

  return handleSubmitRequest(req, { adminClient, siteUrl });
});
