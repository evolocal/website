import { createClient } from "jsr:@supabase/supabase-js@2";

import {
  buildPrivilegedCorsHeaders,
  evaluatePrivilegedOrigin,
  originNotAllowedResponse,
} from "../_shared/cors.ts";
import { createLogger, resolveRequestId } from "../_shared/logger.ts";
import { extractOwnedAttachmentPaths, validateScreenshotFiles } from "./attachments.ts";
import {
  FEEDBACK_CORS_METHODS,
  handleFeedbackRequest,
  jsonResponse,
  type FeedbackAdminClient,
} from "./handler.ts";
import { parseFeedbackTicket } from "./validate.ts";

const logger = createLogger("edge:inferyard-feedback");

Deno.serve(async (req: Request) => {
  const requestId = resolveRequestId(req.headers);
  const siteUrl = Deno.env.get("SITE_URL") ?? undefined;
  const originCheck = evaluatePrivilegedOrigin(req, siteUrl);
  if (!originCheck.allowed) {
    logger.warn("inferyard_feedback_origin_rejected", {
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
        ...buildPrivilegedCorsHeaders(allowedOrigin, FEEDBACK_CORS_METHODS),
        "X-Request-Id": requestId,
      },
    });
  }
  if (req.method !== "POST" && req.method !== "DELETE") {
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId, allowedOrigin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    logger.error("inferyard_feedback_not_configured", { request_id: requestId, status: 500 });
    return jsonResponse({ error: "server_not_configured" }, 500, requestId, allowedOrigin);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient: FeedbackAdminClient = {
    auth: {
      getUser: (token) => supabase.auth.getUser(token),
    },
    from: (table) => supabase.from(table),
    rpc: (fn, params) => supabase.rpc(fn, params),
    storage: {
      from: (bucket) => {
        const storageBucket = supabase.storage.from(bucket);
        return {
          upload: (path, fileBody, options) => storageBucket.upload(path, fileBody, options),
          remove: (paths) => storageBucket.remove(paths),
        };
      },
    },
  };

  return handleFeedbackRequest(req, {
    adminClient,
    parseTicket: parseFeedbackTicket,
    validateScreenshots: validateScreenshotFiles,
    extractOwnedPaths: extractOwnedAttachmentPaths,
    siteUrl,
  });
});
