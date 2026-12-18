"use client";

import { z } from "zod";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import {
  FEEDBACK_ATTACHMENTS_BUCKET,
  FEEDBACK_MAX_TICKETS_PER_HOUR,
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
  feedbackSubmitResultSchema,
  feedbackTicketInputSchema,
  myFeedbackTicketSchema,
  type FeedbackSubmitResult,
  type FeedbackTicketInput,
  type MyFeedbackTicket,
} from "@/modules/community/feedback-contracts";

const MY_FEEDBACK_COLUMNS = [
  "id",
  "schema_version",
  "source",
  "category",
  "title",
  "description",
  "status",
  "error_code",
  "app_version",
  "os_platform",
  "hardware_label",
  "hardware_class",
  "diagnostics",
  "attachments",
  "admin_reply",
  "admin_replied_at",
  "admin_replied_by",
  "github_issue_repo",
  "github_issue_number",
  "github_issue_url",
  "created_at",
  "updated_at",
].join(", ");

const SIGNED_URL_EXPIRES_IN = 3600;
const MAX_ATTACHMENT_MIB = Math.round(MAX_FEEDBACK_ATTACHMENT_BYTES / (1024 * 1024));

const errorBodySchema = z.object({
  error: z.string().optional(),
  limit_per_hour: z.number().optional(),
});

function requireClient(locale: Locale = DEFAULT_LOCALE) {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error(getCommunityFeedbackMessages(locale).api.supabaseNotConfigured);
  }
  return client;
}

async function requireFeedbackEndpointAuth(locale: Locale = DEFAULT_LOCALE) {
  const api = getCommunityFeedbackMessages(locale).api;
  const client = requireClient(locale);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!url || !publishableKey) {
    throw new Error(api.supabaseUrlNotConfigured);
  }

  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error(api.signInWithGitHubRequired);
  }

  return {
    endpoint: `${url.replace(/\/+$/, "")}/functions/v1/inferyard-feedback`,
    token,
    publishableKey,
  };
}

function mapFeedbackErrorMessage(
  code: string | undefined,
  status: number,
  locale: Locale = DEFAULT_LOCALE,
  limitPerHour?: number,
): string {
  const api = getCommunityFeedbackMessages(locale).api;
  switch (code) {
    case "missing_bearer_token":
    case "empty_bearer_token":
    case "invalid_or_expired_token":
      return api.sessionExpired;
    case "github_identity_required":
    case "github_profile_sync_failed":
    case "profile_unavailable":
      return api.githubIdentityRequired;
    case "account_blocked":
      return api.accountBlocked;
    case "payload_too_large":
      return api.payloadTooLarge;
    case "too_many_screenshots":
      return api.tooManyScreenshots(MAX_FEEDBACK_ATTACHMENTS);
    case "empty_screenshot":
      return api.emptyScreenshot;
    case "invalid_screenshot_type":
      return api.invalidScreenshotType;
    case "screenshot_too_large":
      return api.screenshotTooLarge(MAX_ATTACHMENT_MIB);
    case "invalid_multipart_payload":
      return api.invalidMultipartPayload;
    case "screenshot_upload_failed":
      return api.screenshotUploadFailed;
    case "screenshot_upload_incomplete":
      return api.screenshotUploadIncomplete;
    case "attachment_cleanup_failed":
      return api.attachmentCleanupFailed;
    case "ticket_not_found":
      return api.deleteTicketNotFound;
    case "rate_limit_exceeded":
      return api.rateLimitExceeded(limitPerHour ?? FEEDBACK_MAX_TICKETS_PER_HOUR);
    case "empty_payload":
    case "invalid_payload":
    case "invalid_title":
      return api.invalidPayload;
    default:
      return code ? api.submitFailedWithCode(code) : api.submitFailedWithStatus(status);
  }
}

export async function submitFeedbackTicket(
  input: z.input<typeof feedbackTicketInputSchema>,
  locale: Locale = DEFAULT_LOCALE,
  options?: { screenshots?: File[] },
): Promise<FeedbackSubmitResult> {
  const api = getCommunityFeedbackMessages(locale).api;
  const validated: FeedbackTicketInput = feedbackTicketInputSchema.parse(input);
  const { endpoint, token, publishableKey } = await requireFeedbackEndpointAuth(locale);

  const screenshots = options?.screenshots ?? [];
  const hasScreenshots = screenshots.length > 0;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: publishableKey,
  };
  let body: BodyInit;
  if (hasScreenshots) {
    const form = new FormData();
    form.append("payload", JSON.stringify(validated));
    for (const file of screenshots) {
      form.append("screenshots", file, file.name);
    }
    body = form;
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(validated);
  }

  let response: Response;
  try {
    response = await fetch(endpoint, { method: "POST", headers, body });
  } catch (err) {
    throw new Error(
      err instanceof Error ? api.networkRequestFailed(err.message) : api.feedbackServiceUnavailable,
    );
  }

  const rawBody: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const parsedErr = errorBodySchema.safeParse(rawBody);
    const code = parsedErr.success ? parsedErr.data.error : undefined;
    const limit = parsedErr.success ? parsedErr.data.limit_per_hour : undefined;
    throw new Error(mapFeedbackErrorMessage(code, response.status, locale, limit));
  }

  const parsed = feedbackSubmitResultSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new Error(api.invalidSubmitResponse);
  }
  return parsed.data;
}

export async function fetchMyFeedbackTickets(
  locale: Locale = DEFAULT_LOCALE,
): Promise<MyFeedbackTicket[]> {
  const client = requireClient(locale);
  const api = getCommunityFeedbackMessages(locale).api;
  const { data, error } = await client
    .from("feedback_tickets")
    .select(MY_FEEDBACK_COLUMNS)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (error) {
    throw new Error(error.message);
  }
  const parsed = z.array(myFeedbackTicketSchema).safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error(api.invalidTicketsResponse);
  }
  return parsed.data;
}

export async function fetchMyFeedbackAttachmentUrls(
  paths: string[],
  locale: Locale = DEFAULT_LOCALE,
): Promise<Record<string, string>> {
  const uniquePaths = [...new Set(paths.map((p) => p.trim()).filter(Boolean))];
  if (uniquePaths.length === 0) return {};

  const client = requireClient(locale);
  const api = getCommunityFeedbackMessages(locale).api;
  const { data, error } = await client.storage
    .from(FEEDBACK_ATTACHMENTS_BUCKET)
    .createSignedUrls(uniquePaths, SIGNED_URL_EXPIRES_IN);
  if (error) {
    throw new Error(api.attachmentUrlsFailed);
  }

  const urls: Record<string, string> = {};
  for (const entry of data ?? []) {
    const signed = entry.signedUrl ?? entry.signedURL ?? null;
    if (entry.path && signed && !entry.error) {
      urls[entry.path] = signed;
    }
  }
  return urls;
}

export async function closeMyFeedbackTicket(
  id: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<void> {
  const client = requireClient(locale);
  const { error } = await client.rpc("close_my_feedback_ticket", { p_id: id });
  if (error) {
    throw new Error(getCommunityFeedbackMessages(locale).api.closeTicketFailed);
  }
}

export async function deleteMyFeedbackTicket(
  id: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<void> {
  const api = getCommunityFeedbackMessages(locale).api;
  const { endpoint, token, publishableKey } = await requireFeedbackEndpointAuth(locale);

  let response: Response;
  try {
    response = await fetch(`${endpoint}?id=${encodeURIComponent(String(id))}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: publishableKey,
      },
    });
  } catch (err) {
    throw new Error(
      err instanceof Error ? api.networkRequestFailed(err.message) : api.feedbackServiceUnavailable,
    );
  }

  if (response.ok) return;

  const rawBody: unknown = await response.json().catch(() => ({}));
  const parsedErr = errorBodySchema.safeParse(rawBody);
  const code = parsedErr.success ? parsedErr.data.error : undefined;
  if (code) {
    throw new Error(mapFeedbackErrorMessage(code, response.status, locale));
  }
  throw new Error(response.status === 404 ? api.deleteTicketNotFound : api.deleteTicketFailed);
}
