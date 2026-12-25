// Supabase Edge Function: authenticated ingestion and deletion gate for feedback-ticket.v1.
// Deploy with: npx supabase functions deploy inferyard-feedback --no-verify-jwt
// (JWT and GitHub provider identity are verified explicitly inside the handler.)

import { createClient } from "jsr:@supabase/supabase-js@2";

import { createLogger, resolveRequestId } from "../_shared/logger.ts";
import { extractOwnedAttachmentPaths, validateScreenshotFiles } from "./attachments.ts";
import {
  CORS_HEADERS,
  handleFeedbackRequest,
  jsonResponse,
  type FeedbackAdminClient,
} from "./handler.ts";
import { parseFeedbackTicket } from "./validate.ts";

const logger = createLogger("edge:inferyard-feedback");

Deno.serve(async (req: Request) => {
  const requestId = resolveRequestId(req.headers);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { ...CORS_HEADERS, "X-Request-Id": requestId } });
  }
  if (req.method !== "POST" && req.method !== "DELETE") {
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    logger.error("inferyard_feedback_not_configured", { request_id: requestId, status: 500 });
    return jsonResponse({ error: "server_not_configured" }, 500, requestId);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as FeedbackAdminClient;

  return handleFeedbackRequest(req, {
    adminClient,
    parseTicket: parseFeedbackTicket,
    validateScreenshots: validateScreenshotFiles,
    extractOwnedPaths: extractOwnedAttachmentPaths,
    siteUrl: Deno.env.get("SITE_URL") ?? undefined,
  });
});
