import {
  FEEDBACK_ATTACHMENTS_BUCKET,
  MAX_FEEDBACK_MULTIPART_BYTES,
  type ScreenshotFileLike,
  type ScreenshotValidationResult,
  type ValidatedScreenshot,
} from "./attachments.ts";
import { MAX_BODY_BYTES, MAX_TICKETS_PER_HOUR } from "./validate.ts";

export { FEEDBACK_ATTACHMENTS_BUCKET };
export type { ScreenshotFileLike, ScreenshotValidationResult, ValidatedScreenshot };

export const DEFAULT_SITE_URL = "https://evolocal.ai";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, DELETE, OPTIONS",
};

interface QueryResult<T = unknown> {
  data: T | null;
  error: { message: string } | null;
}

interface FeedbackTableChain {
  select(columns: string): FeedbackTableChain;
  update(patch: Record<string, unknown>): FeedbackTableChain;
  delete(): FeedbackTableChain;
  eq(column: string, value: unknown): FeedbackTableChain;
  maybeSingle(): PromiseLike<QueryResult<unknown>>;
}

export interface FeedbackStorageClient {
  from(bucket: string): {
    upload(
      path: string,
      fileBody: Uint8Array,
      options: { contentType: string; upsert: boolean },
    ): PromiseLike<QueryResult<unknown>>;
    remove(paths: string[]): PromiseLike<QueryResult<unknown>>;
  };
}

export interface FeedbackAdminClient {
  auth: {
    getUser(token: string): PromiseLike<{
      data: {
        user: {
          id: string;
          identities?: Array<{ provider?: string }> | null;
        } | null;
      };
      error: { message: string } | null;
    }>;
  };
  from(table: string): unknown;
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<QueryResult<unknown>>;
  storage: FeedbackStorageClient;
}

export interface FeedbackHandlerDeps {
  adminClient: FeedbackAdminClient;
  parseTicket: (raw: unknown) => unknown;
  validateScreenshots: (files: readonly ScreenshotFileLike[]) => Promise<ScreenshotValidationResult>;
  extractOwnedPaths: (attachments: unknown, userId: string) => string[];
  siteUrl?: string;
  randomUUID?: () => string;
}

export function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

export async function readBoundedBytes(
  req: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const contentLen = req.headers.get("content-length");
  if (contentLen && Number(contentLen) > maxBytes) return null;
  if (!req.body) return new Uint8Array(new ArrayBuffer(0));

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

  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function authenticateGitHubUser(
  req: Request,
  adminClient: FeedbackAdminClient,
): Promise<{ userId: string } | { response: Response }> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { response: jsonResponse({ error: "missing_bearer_token" }, 401) };
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return { response: jsonResponse({ error: "empty_bearer_token" }, 401) };
  }

  const { data: userData, error: authErr } = await adminClient.auth.getUser(token);
  if (authErr || !userData?.user) {
    return { response: jsonResponse({ error: "invalid_or_expired_token" }, 401) };
  }
  const user = userData.user;
  const hasGitHubIdentity = Boolean(
    user.identities?.some((identity) => identity.provider === "github"),
  );
  if (!hasGitHubIdentity) {
    return { response: jsonResponse({ error: "github_identity_required" }, 403) };
  }
  return { userId: user.id };
}

function parseTicketJson(
  rawText: string,
  parseTicket: (raw: unknown) => unknown,
): { ticket: unknown } | { response: Response } {
  try {
    return { ticket: parseTicket(JSON.parse(rawText)) };
  } catch (err) {
    const msg =
      err instanceof SyntaxError
        ? "invalid_payload"
        : err instanceof Error
          ? err.message
          : "invalid_payload";
    return { response: jsonResponse({ error: msg }, 400) };
  }
}

async function parsePostSubmission(
  req: Request,
  deps: FeedbackHandlerDeps,
): Promise<{ ticket: unknown; screenshots: ValidatedScreenshot[] } | { response: Response }> {
  const rawContentType = req.headers.get("content-type") ?? "";
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";

  if (mediaType === "multipart/form-data") {
    const rawBytes = await readBoundedBytes(req, MAX_FEEDBACK_MULTIPART_BYTES);
    if (rawBytes === null) {
      return {
        response: jsonResponse(
          { error: "payload_too_large", max_bytes: MAX_FEEDBACK_MULTIPART_BYTES },
          413,
        ),
      };
    }

    let formData: FormData;
    try {
      formData = await new Response(rawBytes, {
        headers: { "content-type": rawContentType },
      }).formData();
    } catch {
      return { response: jsonResponse({ error: "invalid_multipart_payload" }, 400) };
    }

    const payloadEntry = formData.get("payload");
    if (typeof payloadEntry !== "string") {
      return { response: jsonResponse({ error: "invalid_multipart_payload" }, 400) };
    }
    const payloadBytes = new TextEncoder().encode(payloadEntry);
    if (payloadBytes.byteLength > MAX_BODY_BYTES) {
      return {
        response: jsonResponse({ error: "payload_too_large", max_bytes: MAX_BODY_BYTES }, 413),
      };
    }
    if (payloadBytes.byteLength === 0) {
      return { response: jsonResponse({ error: "empty_payload" }, 400) };
    }

    const parsedTicket = parseTicketJson(payloadEntry, deps.parseTicket);
    if ("response" in parsedTicket) return parsedTicket;

    const files: ScreenshotFileLike[] = [];
    for (const entry of formData.getAll("screenshots")) {
      if (typeof entry === "string") {
        return { response: jsonResponse({ error: "invalid_multipart_payload" }, 400) };
      }
      files.push(entry);
    }

    const validated = await deps.validateScreenshots(files);
    if (!validated.ok) {
      const errBody: Record<string, unknown> = { error: validated.error };
      if (validated.max_bytes !== undefined) errBody.max_bytes = validated.max_bytes;
      if (validated.max_count !== undefined) errBody.max_count = validated.max_count;
      return { response: jsonResponse(errBody, validated.status) };
    }

    return { ticket: parsedTicket.ticket, screenshots: validated.screenshots };
  }

  const rawBytes = await readBoundedBytes(req, MAX_BODY_BYTES);
  if (rawBytes === null) {
    return {
      response: jsonResponse({ error: "payload_too_large", max_bytes: MAX_BODY_BYTES }, 413),
    };
  }
  if (rawBytes.byteLength === 0) {
    return { response: jsonResponse({ error: "empty_payload" }, 400) };
  }

  const parsedTicket = parseTicketJson(new TextDecoder().decode(rawBytes), deps.parseTicket);
  if ("response" in parsedTicket) return parsedTicket;

  return { ticket: parsedTicket.ticket, screenshots: [] };
}

async function rollbackTicketAndUploads(
  adminClient: FeedbackAdminClient,
  userId: string,
  ticketId: number,
  attemptedPaths: string[],
): Promise<{ storageCleaned: boolean; ticketRolledBack: boolean }> {
  let storageCleaned = true;
  if (attemptedPaths.length > 0) {
    try {
      const { error } = await adminClient.storage
        .from(FEEDBACK_ATTACHMENTS_BUCKET)
        .remove(attemptedPaths);
      if (error) storageCleaned = false;
    } catch {
      storageCleaned = false;
    }
  }

  let ticketRolledBack = false;
  try {
    const { data, error } = await adminClient.rpc("rollback_feedback_ticket", {
      p_user_id: userId,
      p_ticket_id: ticketId,
    });
    ticketRolledBack = !error && data === true;
  } catch {
    ticketRolledBack = false;
  }

  return { storageCleaned, ticketRolledBack };
}

async function handlePostFeedback(
  req: Request,
  userId: string,
  deps: FeedbackHandlerDeps,
): Promise<Response> {
  const { adminClient } = deps;
  const parsed = await parsePostSubmission(req, deps);
  if ("response" in parsed) return parsed.response;

  const { error: syncErr } = await adminClient.rpc("sync_profile_from_github_identity", {
    p_user_id: userId,
  });
  if (syncErr) {
    return jsonResponse({ error: "github_profile_sync_failed" }, 403);
  }

  const { data: result, error: ingestErr } = await adminClient.rpc("ingest_feedback_ticket", {
    p_user_id: userId,
    p_payload: parsed.ticket,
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
  if (publicBody.outcome !== "created" || !Number.isSafeInteger(ticketId) || ticketId <= 0) {
    return jsonResponse(publicBody, httpStatus);
  }

  const attemptedPaths: string[] = [];
  const storedAttachments: Array<Record<string, unknown>> = [];
  const makeUuid = deps.randomUUID ?? (() => crypto.randomUUID());

  if (parsed.screenshots.length > 0) {
    try {
      const bucket = adminClient.storage.from(FEEDBACK_ATTACHMENTS_BUCKET);
      for (const shot of parsed.screenshots) {
        const objectPath = `${userId}/${ticketId}/${makeUuid()}.${shot.ext}`;
        attemptedPaths.push(objectPath);
        const { error: uploadErr } = await bucket.upload(objectPath, shot.bytes, {
          contentType: shot.content_type,
          upsert: false,
        });
        if (uploadErr) throw new Error(uploadErr.message);
        storedAttachments.push({
          path: objectPath,
          filename: shot.filename,
          content_type: shot.content_type,
          size_bytes: shot.size_bytes,
          width: shot.width,
          height: shot.height,
        });
      }

      const updateChain = (adminClient.from("feedback_tickets") as FeedbackTableChain)
        .update({ attachments: storedAttachments })
        .eq("id", ticketId)
        .eq("user_id", userId)
        .select("id");
      const updateRes = await (updateChain as unknown as PromiseLike<QueryResult<unknown[]>>);
      if (updateRes.error || !Array.isArray(updateRes.data) || updateRes.data.length === 0) {
        throw new Error(updateRes.error?.message ?? "ticket_attachment_update_failed");
      }
    } catch {
      const { storageCleaned, ticketRolledBack } = await rollbackTicketAndUploads(
        adminClient,
        userId,
        ticketId,
        attemptedPaths,
      );
      if (ticketRolledBack && storageCleaned) {
        return jsonResponse({ error: "screenshot_upload_failed", rolled_back: true }, 500);
      }
      console.error("inferyard_feedback_rollback_incomplete", {
        ticketId,
        ticketRolledBack,
        storageCleaned,
      });
      return jsonResponse(
        {
          error: "screenshot_upload_incomplete",
          ticket_id: ticketId,
          rolled_back: ticketRolledBack,
        },
        500,
      );
    }
  }

  const siteUrl = (deps.siteUrl?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  return jsonResponse(
    {
      outcome: "created",
      ticket_id: ticketId,
      status: typeof publicBody.status === "string" ? publicBody.status : "open",
      workspace_url: `${siteUrl}/me#feedback-${ticketId}`,
      attachments_count: storedAttachments.length,
    },
    httpStatus,
  );
}

function parseDeleteTicketId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw.trim())) return null;
  const id = Number(raw.trim());
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function handleDeleteFeedback(
  req: Request,
  userId: string,
  deps: FeedbackHandlerDeps,
): Promise<Response> {
  const { adminClient } = deps;
  const ticketId = parseDeleteTicketId(new URL(req.url).searchParams.get("id"));
  if (!ticketId) return jsonResponse({ error: "invalid_ticket_id" }, 400);

  const lookupRes = await (adminClient.from("feedback_tickets") as FeedbackTableChain)
    .select("id, user_id, attachments")
    .eq("id", ticketId)
    .eq("user_id", userId)
    .maybeSingle();

  if (lookupRes.error) return jsonResponse({ error: "ticket_lookup_failed" }, 500);
  if (!lookupRes.data || typeof lookupRes.data !== "object") {
    return jsonResponse({ error: "ticket_not_found" }, 404);
  }

  const ticketRow = lookupRes.data as { attachments?: unknown };
  const ownedPaths = deps.extractOwnedPaths(ticketRow.attachments, userId);
  if (ownedPaths.length > 0) {
    const { error: removeErr } = await adminClient.storage
      .from(FEEDBACK_ATTACHMENTS_BUCKET)
      .remove(ownedPaths);
    if (removeErr) return jsonResponse({ error: "attachment_cleanup_failed" }, 502);
  }

  const deleteChain = (adminClient.from("feedback_tickets") as FeedbackTableChain)
    .delete()
    .eq("id", ticketId)
    .eq("user_id", userId)
    .select("id");
  const deleteRes = await (deleteChain as unknown as PromiseLike<QueryResult<unknown[]>>);
  if (deleteRes.error) return jsonResponse({ error: "ticket_delete_failed" }, 500);
  if (!Array.isArray(deleteRes.data) || deleteRes.data.length === 0) {
    return jsonResponse({ error: "ticket_not_found" }, 404);
  }

  return jsonResponse({ outcome: "deleted", ticket_id: ticketId }, 200);
}

export async function handleFeedbackRequest(
  req: Request,
  deps: FeedbackHandlerDeps,
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST" && req.method !== "DELETE") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  // Verify Bearer JWT before allocating request body memory.
  const auth = await authenticateGitHubUser(req, deps.adminClient);
  if ("response" in auth) return auth.response;

  if (req.method === "DELETE") {
    return handleDeleteFeedback(req, auth.userId, deps);
  }
  return handlePostFeedback(req, auth.userId, deps);
}
