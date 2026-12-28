import { asc, eq, sql } from "drizzle-orm";

import { feedItems, ingestRuns, sources, type Database } from "@/db";
import { createLogger, serializeError } from "@/lib/logger";
import type { FeedItemStatus } from "@/modules/content/contracts";
import { toSearchField } from "@/modules/search/tokenize";

import { arxivAdapter } from "./adapters/arxiv";
import { hnAdapter } from "./adapters/hn";
import { rssAdapter } from "./adapters/rss";
import { abortError, assertNotAborted, errorMessage } from "./http";
import { canonicalizeUrl, dedupeKeyFor, htmlToText, titleKeyFor, truncate } from "./normalize";
import { scoreEntry } from "./score";
import { findRecentTitleKeys, refreshStars } from "./store";
import type { AdapterContext, IngestSummary, RawEntry, SourceRow } from "./types";

interface IngestRuntimeOptions {
  now?: Date;
  githubToken?: string | null;
  concurrency?: number;
}

export interface IngestOptions extends IngestRuntimeOptions {
  trigger: "manual" | "cron";
  signal?: AbortSignal;
}

type NewFeedItem = typeof feedItems.$inferInsert;

const DAY_MS = 86_400_000;
const EXCERPT_LENGTH = 400;
const DEFAULT_CONCURRENCY = 4;
const INSERT_BATCH_SIZE = 200;
const FIRST_RUN_LOOKBACK_DAYS = 10;
const logger = createLogger("ingest:run");

function lookbackDaysFor(source: SourceRow, now: Date): number {
  if (!source.lastFetchedAt) return FIRST_RUN_LOOKBACK_DAYS;
  const gapDays = (now.getTime() - source.lastFetchedAt.getTime()) / DAY_MS;
  return Math.max(3, Math.min(14, gapDays + 2));
}

function adapterFor(source: SourceRow) {
  switch (source.type) {
    case "rss":
    case "github_releases":
      return rssAdapter;
    case "hn_query":
      return hnAdapter;
    case "arxiv_query":
      return arxivAdapter;
    default:
      throw new Error(`未知的来源类型：${String(source.type)}`);
  }
}

function pointsOf(extra: RawEntry["extra"]): number | undefined {
  const points = extra?.points;
  return typeof points === "number" ? points : undefined;
}

async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  if (items.length === 0) return [];
  const workerCount = Math.min(Math.max(1, Math.floor(limit)), items.length);
  const results = new Array<R>(items.length);
  const iterator = items.entries();
  const lane = async () => {
    while (true) {
      assertNotAborted(signal);
      const step = iterator.next();
      if (step.done) break;
      const [index, item] = step.value;
      results[index] = await worker(item);
      assertNotAborted(signal);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, lane));
  return results;
}

interface SourceFetchResult {
  source: SourceRow;
  status: "ok" | "error";
  entries: RawEntry[];
  error: string | null;
}

interface PreparedEntry {
  source: SourceRow;
  raw: RawEntry;
  url: string;
  canonicalUrl: string;
  dedupeKey: string;
  title: string;
  titleKey: string | null;
}

function buildFeedItem(prepared: PreparedEntry, now: Date): NewFeedItem {
  const { source, raw, url, canonicalUrl, dedupeKey, title, titleKey } = prepared;
  const excerpt = truncate(htmlToText(raw.content), EXCERPT_LENGTH);
  const scored = scoreEntry({ title, excerpt, extraPoints: pointsOf(raw.extra) }, source);
  const minScore = source.minScore ?? 0;

  let status: FeedItemStatus;
  let rejectReason: string | null = null;
  if (!scored.relevant) {
    status = "rejected";
    rejectReason = "off-topic";
  } else if (scored.score < minScore) {
    status = "rejected";
    rejectReason = "low-score";
  } else {
    status = source.autoApprove ? "approved" : "pending";
  }

  const publishedAt =
    raw.publishedAt && raw.publishedAt.getTime() <= now.getTime() + DAY_MS ? raw.publishedAt : null;

  return {
    sourceId: source.id,
    externalId: raw.externalId,
    url,
    canonicalUrl,
    dedupeKey,
    title,
    titleKey,
    excerpt,
    author: raw.author,
    publishedAt,
    itemType: raw.itemType,
    score: scored.score,
    status,
    rejectReason,
    approvedAt: status === "approved" ? now : null,
    decidedAt: status === "pending" ? null : now,
    raw: { ...raw.extra, matchedTerms: scored.matchedTerms },
    searchTitle: toSearchField(title),
    searchBody: toSearchField(excerpt),
    createdAt: now,
  };
}

function emptySummary(runId: number, startedAt: Date): IngestSummary {
  return {
    runId,
    startedAt,
    finishedAt: startedAt,
    sourceCount: 0,
    sourcesOk: 0,
    fetched: 0,
    inserted: 0,
    duplicates: 0,
    pending: 0,
    autoApproved: 0,
    rejected: 0,
    starsRefreshed: 0,
    errors: [],
  };
}

export async function runIngest(db: Database, options: IngestOptions): Promise<IngestSummary> {
  const { signal } = options;
  assertNotAborted(signal);
  const now = options.now ?? new Date();
  const startedAt = new Date();
  const [run] = await db
    .insert(ingestRuns)
    .values({ trigger: options.trigger, status: "running", startedAt })
    .returning({ id: ingestRuns.id });
  const summary = emptySummary(run.id, startedAt);

  try {
    assertNotAborted(signal);
    const enabledSources = await db.select().from(sources).where(eq(sources.enabled, true)).orderBy(asc(sources.id));
    summary.sourceCount = enabledSources.length;

    const fetchedResults = await runPool(
      enabledSources,
      options.concurrency ?? DEFAULT_CONCURRENCY,
      async (source): Promise<SourceFetchResult> => {
        assertNotAborted(signal);
        try {
          const context: AdapterContext = { now, lookbackDays: lookbackDaysFor(source, now), signal };
          const entries = await adapterFor(source)(source, context);
          assertNotAborted(signal);
          return { source, status: "ok", entries, error: null };
        } catch (error) {
          if (signal?.aborted) throw abortError(signal);
          return { source, status: "error", entries: [], error: errorMessage(error) };
        }
      },
      signal,
    );

    const seenUrls = new Set<string>();
    const prepared: PreparedEntry[] = [];
    for (const result of fetchedResults) {
      if (result.status === "error") {
        summary.errors.push({ source: result.source.name, message: result.error ?? "未知错误" });
        continue;
      }
      summary.sourcesOk++;
      summary.fetched += result.entries.length;
      for (const raw of result.entries) {
        const url = raw.url.trim();
        if (!/^https?:\/\//i.test(url)) continue;
        const canonicalUrl = canonicalizeUrl(url);
        const dedupeKey = dedupeKeyFor(canonicalUrl);
        if (seenUrls.has(dedupeKey)) {
          summary.duplicates++;
          continue;
        }
        seenUrls.add(dedupeKey);

        const rawTitle = result.source.type === "rss" ? htmlToText(raw.title) : raw.title;
        const title = rawTitle.replace(/\s+/g, " ").trim();
        if (!title) continue;
        prepared.push({
          source: result.source,
          raw,
          url,
          canonicalUrl,
          dedupeKey,
          title,
          titleKey: titleKeyFor(title),
        });
      }
    }

    assertNotAborted(signal);
    const recentTitles = await findRecentTitleKeys(
      db,
      prepared.map((entry) => entry.titleKey),
      now,
      signal,
    );

    const candidates: NewFeedItem[] = [];
    const itemCounts = new Map<number, number>();
    for (const entry of prepared) {
      if (entry.titleKey && recentTitles.has(entry.titleKey)) {
        summary.duplicates++;
        continue;
      }
      if (entry.titleKey) recentTitles.add(entry.titleKey);
      candidates.push(buildFeedItem(entry, now));
      itemCounts.set(entry.source.id, (itemCounts.get(entry.source.id) ?? 0) + 1);
    }

    for (let i = 0; i < candidates.length; i += INSERT_BATCH_SIZE) {
      assertNotAborted(signal);
      const chunk = candidates.slice(i, i + INSERT_BATCH_SIZE);
      const inserted = await db
        .insert(feedItems)
        .values(chunk)
        .onConflictDoNothing()
        .returning({ id: feedItems.id, status: feedItems.status });

      summary.inserted += inserted.length;
      summary.duplicates += chunk.length - inserted.length;
      for (const row of inserted) {
        if (row.status === "pending") summary.pending++;
        else if (row.status === "approved") summary.autoApproved++;
        else summary.rejected++;
      }
    }

    if (fetchedResults.length > 0) {
      assertNotAborted(signal);
      const valuesSql = sql.join(
        fetchedResults.map(
          (outcome) =>
            sql`(${outcome.source.id}::integer, ${outcome.status}::text, ${outcome.error}::text, ${itemCounts.get(outcome.source.id) ?? 0}::integer)`,
        ),
        sql`, `,
      );
      await db.execute(sql`
        update ${sources} as s
        set
          last_fetched_at = case
            when v.last_status = 'ok' then ${now.toISOString()}::timestamptz
            else s.last_fetched_at
          end,
          last_status = v.last_status,
          last_error = v.last_error,
          last_item_count = v.last_item_count
        from (values ${valuesSql}) as v(id, last_status, last_error, last_item_count)
        where s.id = v.id
      `);
    }

    assertNotAborted(signal);
    const stars = await refreshStars(db, { now, githubToken: options.githubToken ?? null, signal });
    summary.starsRefreshed = stars.refreshed;
    if (stars.error) summary.errors.push({ source: "GitHub 星标刷新", message: stars.error });

    assertNotAborted(signal);
    const finishedAt = new Date();
    const status = summary.sourcesOk > 0 ? "ok" : "error";
    await db
      .update(ingestRuns)
      .set({
        status,
        finishedAt,
        error: summary.errors.length > 0 ? summary.errors.map((e) => `${e.source}: ${e.message}`).join("\n") : null,
        stats: {
          sourceCount: summary.sourceCount,
          sourcesOk: summary.sourcesOk,
          fetched: summary.fetched,
          inserted: summary.inserted,
          duplicates: summary.duplicates,
          pending: summary.pending,
          autoApproved: summary.autoApproved,
          rejected: summary.rejected,
          starsRefreshed: summary.starsRefreshed,
        },
      })
      .where(eq(ingestRuns.id, run.id));

    const elapsedMs = finishedAt.getTime() - startedAt.getTime();
    const failedSources = summary.errors.map((e) => e.source);
    const runFields = {
      run_id: run.id,
      trigger: options.trigger,
      sources_ok: summary.sourcesOk,
      source_count: summary.sourceCount,
      failed_sources: failedSources,
      fetched: summary.fetched,
      inserted: summary.inserted,
      stars_refreshed: summary.starsRefreshed,
      elapsed_ms: elapsedMs,
    };
    if (status === "error") {
      logger.error("ingest_run_failed", runFields);
    } else if (summary.errors.length > 0 || summary.sourcesOk < summary.sourceCount) {
      logger.warn("ingest_run_partial_failure", runFields);
    } else {
      logger.info("ingest_run_completed", runFields);
    }
  } catch (error) {
    logger.error("ingest_run_failed", {
      run_id: run.id,
      trigger: options.trigger,
      sources_ok: summary.sourcesOk,
      source_count: summary.sourceCount,
      failed_sources: summary.errors.map((e) => e.source),
      elapsed_ms: Date.now() - startedAt.getTime(),
      ...(signal?.aborted ? { aborted: true } : {}),
      error: serializeError(error),
    });
    if (!signal?.aborted) {
      await db
        .update(ingestRuns)
        .set({ status: "error", finishedAt: new Date(), error: errorMessage(error) })
        .where(eq(ingestRuns.id, run.id));
    }
    throw error;
  }

  summary.finishedAt = new Date();
  return summary;
}
