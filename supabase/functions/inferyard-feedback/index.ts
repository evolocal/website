// Supabase Edge Function: authenticated ingestion and deletion gate for feedback-ticket.v1.
// Deploy with: npx supabase functions deploy inferyard-feedback --no-verify-jwt
// (JWT and GitHub provider identity are verified explicitly inside the handler.)

import { createClient } from "jsr:@supabase/supabase-js@2";

import { extractOwnedAttachmentPaths, validateScreenshotFiles } from "./attachments.ts";
import {
  CORS_HEADERS,
  handleFeedbackRequest,
  jsonResponse,
  type FeedbackAdminClient,
} from "./handler.ts";
import { parseFeedbackTicket } from "./validate.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST" && req.method !== "DELETE") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "server_not_configured" }, 500);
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
