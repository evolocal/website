"use client";

import { z } from "zod";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { createLogger } from "@/lib/logger";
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
const FEEDBACK_REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTACHMENT_MIB = Math.round(MAX_FEEDBACK_ATTACHMENT_BYTES / (1024 * 1024));
const logger = createLogger("community:feedback-client-api");

const errorBodySchema = z.object({
  error: z.string().optional(),
  limit_per_hour: z.number().optional(),
});

const deleteResultSchema = z.object({
  outcome: z.literal("deleted"),
  ticket_id: z.number().int().positive().optional(),
});

interface TimedJsonResponse {
  status: number;
  ok: boolean;
  body: unknown;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FEEDBACK_REQUEST_TIMEOUT_MS,
): Promise<TimedJsonResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (response.status === 204) {
      return { status: response.status, ok: response.ok, body: undefined };
    }
    const text = await response.text();
    if (controller.signal.aborted) {
      throw controller.signal.reason ?? new DOMException("The operation was aborted", "AbortError");
    }
    if (!text) {
      return { status: response.status, ok: response.ok, body: undefined };
    }
    try {
      return { status: response.status, ok: response.ok, body: JSON.parse(text) };
    } catch {
      return { status: response.status, ok: response.ok, body: undefined };
    }
  } finally {
    clearTimeout(timer);
  }
}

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
  options?: { screenshots?: File[]; timeoutMs?: number },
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

  let response: TimedJsonResponse;
  try {
    response = await fetchJsonWithTimeout(
      endpoint,
      { method: "POST", headers, body },
      options?.timeoutMs,
    );
  } catch (err) {
    throw new Error(
      err instanceof Error ? api.networkRequestFailed(err.message) : api.feedbackServiceUnavailable,
    );
  }

  const rawBody: unknown = response.body ?? {};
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

export interface MyFeedbackTicketsPage {
  items: MyFeedbackTicket[];
  total: number;
  page: number;
  pageSize: number;
}

interface FeedbackTicketsRangeOptions {
  page?: number;
  offset?: number;
  pageSize?: number;
}

interface FeedbackTicketsLocaleOptions {
  locale?: Locale;
}

export type FetchMyFeedbackTicketsPagedOptions = FeedbackTicketsRangeOptions &
  FeedbackTicketsLocaleOptions;

export async function fetchMyFeedbackTicketsPaged(
  options: FetchMyFeedbackTicketsPagedOptions = {},
): Promise<MyFeedbackTicketsPage> {
  const locale = options.locale ?? DEFAULT_LOCALE;
  const pageSize = Math.min(Math.max(Math.trunc(options.pageSize ?? 10), 1), 100);
  const hasExplicitOffset =
    typeof options.offset === "number" && Number.isFinite(options.offset) && options.offset >= 0;
  const from = hasExplicitOffset
    ? Math.trunc(options.offset ?? 0)
    : (Math.max(1, Math.trunc(options.page ?? 1)) - 1) * pageSize;
  const requestedPage = Math.floor(from / pageSize) + 1;
  const client = requireClient(locale);
  const api = getCommunityFeedbackMessages(locale).api;

  const queryRange = (start: number, end: number) =>
    client
      .from("feedback_tickets")
      .select(MY_FEEDBACK_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, end);

  const first = await queryRange(from, from + pageSize - 1);
  let rows = first.data ?? [];
  let total = first.count ?? rows.length;
  let resolvedPage = requestedPage;

  if (first.error && (first.error.code === "PGRST103" || /range not satisfiable/i.test(first.error.message))) {
    const probe = await queryRange(0, 0);
    if (probe.error && probe.error.code !== "PGRST103") throw new Error(probe.error.message);
    total = probe.count ?? 0;
    resolvedPage = Math.max(1, Math.ceil(total / pageSize));
    if (hasExplicitOffset) {
      rows = [];
    } else if (total > 0) {
      const retryFrom = (resolvedPage - 1) * pageSize;
      const retry = await queryRange(retryFrom, retryFrom + pageSize - 1);
      if (retry.error) throw new Error(retry.error.message);
      rows = retry.data ?? [];
      if (typeof retry.count === "number") total = retry.count;
    } else {
      rows = [];
    }
  } else if (first.error) {
    throw new Error(first.error.message);
  } else if (total > 0 && from >= total) {
    resolvedPage = Math.max(1, Math.ceil(total / pageSize));
    if (hasExplicitOffset) {
      rows = [];
    } else {
      const retryFrom = (resolvedPage - 1) * pageSize;
      const retry = await queryRange(retryFrom, retryFrom + pageSize - 1);
      if (retry.error) throw new Error(retry.error.message);
      rows = retry.data ?? [];
      if (typeof retry.count === "number") total = retry.count;
    }
  } else if (total === 0) {
    resolvedPage = 1;
  }

  const parsed = z.array(myFeedbackTicketSchema).safeParse(rows);
  if (!parsed.success) {
    throw new Error(api.invalidTicketsResponse);
  }
  return { items: parsed.data, total, page: resolvedPage, pageSize };
}

export async function fetchMyFeedbackTicketById(
  id: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<MyFeedbackTicket | null> {
  const client = requireClient(locale);
  const api = getCommunityFeedbackMessages(locale).api;
  const { data, error } = await client
    .from("feedback_tickets")
    .select(MY_FEEDBACK_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;
  const parsed = myFeedbackTicketSchema.safeParse(data);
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
  const failedEntries: Array<{ path: string; error: string }> = [];
  for (const entry of data ?? []) {
    const signed = entry.signedUrl ?? entry.signedURL ?? null;
    const entryPath = typeof entry.path === "string" ? entry.path : "";
    if (entryPath && signed && !entry.error) {
      urls[entryPath] = signed;
    } else if (entryPath) {
      failedEntries.push({
        path: entryPath,
        error: entry.error ? String(entry.error) : "missing_signed_url",
      });
    }
  }
  for (const p of uniquePaths) {
    if (
      !Object.prototype.hasOwnProperty.call(urls, p) &&
      !failedEntries.some((item) => item.path === p)
    ) {
      failedEntries.push({ path: p, error: "missing_signed_url" });
    }
  }
  if (Object.keys(urls).length === 0) {
    throw new Error(api.attachmentUrlsFailed);
  }
  if (failedEntries.length > 0) {
    logger.warn("feedback_attachment_urls_partial_failed", {
      requested: uniquePaths.length,
      signed: Object.keys(urls).length,
      failed: failedEntries,
    });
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
  options?: { timeoutMs?: number },
): Promise<void> {
  const api = getCommunityFeedbackMessages(locale).api;
  const { endpoint, token, publishableKey } = await requireFeedbackEndpointAuth(locale);

  let response: TimedJsonResponse;
  try {
    response = await fetchJsonWithTimeout(
      `${endpoint}?id=${encodeURIComponent(String(id))}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: publishableKey,
        },
      },
      options?.timeoutMs,
    );
  } catch (err) {
    throw new Error(
      err instanceof Error ? api.networkRequestFailed(err.message) : api.feedbackServiceUnavailable,
    );
  }

  if (response.status === 204) return;

  if (response.ok) {
    const rawOkBody: unknown = response.body ?? null;
    const parsedOk = deleteResultSchema.safeParse(rawOkBody);
    if (
      parsedOk.success &&
      (parsedOk.data.ticket_id === undefined || parsedOk.data.ticket_id === id)
    ) {
      return;
    }
    throw new Error(api.deleteTicketFailed);
  }

  const rawBody: unknown = response.body ?? {};
  const parsedErr = errorBodySchema.safeParse(rawBody);
  const code = parsedErr.success ? parsedErr.data.error : undefined;
  if (code) {
    throw new Error(mapFeedbackErrorMessage(code, response.status, locale));
  }
  throw new Error(response.status === 404 ? api.deleteTicketNotFound : api.deleteTicketFailed);
}
