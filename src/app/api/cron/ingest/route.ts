import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";

import { getDatabase } from "@/db";
import { createLogger, resolveRequestId, serializeError, withRequestId } from "@/lib/logger";
import { CONTENT_TAG, FEED_TAG } from "@/modules/content/queries";
import { withIngestLock } from "@/modules/ingest/lock";
import { runIngest } from "@/modules/ingest/run";

const logger = createLogger("web:cron-ingest");

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !header.startsWith("Bearer ")) return false;
  // 先各自做一次摘要再比较，长度不同的输入耗时也一致。
  const presented = createHash("sha256").update(header.slice(7)).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(presented, expected);
}

export async function POST(request: Request) {
  const requestId = resolveRequestId(request.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });

  if (!authorized(request)) {
    log.warn("cron_ingest_unauthorized", { status: 401, elapsed_ms: Date.now() - startedAt });
    return withRequestId(Response.json({ ok: false, error: "unauthorized" }, { status: 401 }), requestId);
  }

  log.info("cron_ingest_started");
  try {
    const locked = await withIngestLock((signal) =>
      runIngest(getDatabase(), {
        trigger: "cron",
        githubToken: process.env.GITHUB_TOKEN ?? null,
        signal,
      }),
    );
    if (!locked.acquired) {
      log.info("cron_ingest_skipped_locked", { status: 202, elapsed_ms: Date.now() - startedAt });
      return withRequestId(Response.json({ ok: true, skipped: "already running" }, { status: 202 }), requestId);
    }

    const summary = locked.value;
    if (summary.inserted > 0 || summary.starsRefreshed > 0) {
      revalidateTag(FEED_TAG, { expire: 0 });
      revalidateTag(CONTENT_TAG, { expire: 0 });
    }

    const elapsedMs = Date.now() - startedAt;
    const allSourcesFailed = summary.sourceCount > 0 && summary.sourcesOk === 0;
    const hasPartialFailures = summary.errors.length > 0 || summary.sourcesOk < summary.sourceCount;
    const summaryFields = {
      run_id: summary.runId,
      sources_ok: summary.sourcesOk,
      source_count: summary.sourceCount,
      fetched: summary.fetched,
      inserted: summary.inserted,
      duplicates: summary.duplicates,
      pending: summary.pending,
      auto_approved: summary.autoApproved,
      rejected: summary.rejected,
      stars_refreshed: summary.starsRefreshed,
      error_count: summary.errors.length,
      failed_sources: summary.errors.map((e) => e.source),
      elapsed_ms: elapsedMs,
    };
    const responseBody = {
      ok: !allSourcesFailed,
      ...(allSourcesFailed ? { error: "all_sources_failed" } : {}),
      sources: { ok: summary.sourcesOk, total: summary.sourceCount },
      fetched: summary.fetched,
      inserted: summary.inserted,
      duplicates: summary.duplicates,
      pending: summary.pending,
      autoApproved: summary.autoApproved,
      rejected: summary.rejected,
      starsRefreshed: summary.starsRefreshed,
      errors: summary.errors,
    };

    if (allSourcesFailed) {
      log.error("cron_ingest_all_sources_failed", { ...summaryFields, status: 502 });
      return withRequestId(Response.json(responseBody, { status: 502 }), requestId);
    }
    if (hasPartialFailures) {
      log.warn("cron_ingest_completed_partial", summaryFields);
    } else {
      log.info("cron_ingest_completed", summaryFields);
    }

    return withRequestId(Response.json(responseBody), requestId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("cron_ingest_failed", {
      status: 500,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(error),
    });
    return withRequestId(Response.json({ ok: false, error: message }, { status: 500 }), requestId);
  }
}
