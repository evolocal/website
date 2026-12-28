import { and, asc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";

import { feedItems, tools, type Database } from "@/db";
import { createLogger, serializeError } from "@/lib/logger";

import { abortError, assertNotAborted, errorMessage, fetchJson } from "./http";

const DAY_MS = 86_400_000;
const TITLE_WINDOW_DAYS = 14;
const TITLE_LOOKUP_CHUNK = 500;
const logger = createLogger("ingest:stars");

export async function findRecentTitleKeys(
  db: Database,
  titleKeys: Array<string | null | undefined>,
  now: Date,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const uniqueKeys = [
    ...new Set(titleKeys.filter((key): key is string => typeof key === "string" && key.length > 0)),
  ];
  const seen = new Set<string>();
  if (uniqueKeys.length === 0) return seen;

  const cutoff = new Date(now.getTime() - TITLE_WINDOW_DAYS * DAY_MS);
  for (let i = 0; i < uniqueKeys.length; i += TITLE_LOOKUP_CHUNK) {
    assertNotAborted(signal);
    const chunk = uniqueKeys.slice(i, i + TITLE_LOOKUP_CHUNK);
    const rows = await db
      .select({ titleKey: feedItems.titleKey })
      .from(feedItems)
      .where(and(inArray(feedItems.titleKey, chunk), gte(feedItems.createdAt, cutoff)));
    for (const row of rows) {
      if (row.titleKey) seen.add(row.titleKey);
    }
  }
  return seen;
}

interface GitHubRepo {
  stargazers_count?: unknown;
}

const MAX_PG_INT = 2_147_483_647;

function isValidStarCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_PG_INT;
}

export async function refreshStars(
  db: Database,
  options: { now: Date; githubToken?: string | null; signal?: AbortSignal },
): Promise<{ refreshed: number; error: string | null }> {
  assertNotAborted(options.signal);
  const limit = options.githubToken ? 120 : 30;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  if (options.githubToken) headers.authorization = `Bearer ${options.githubToken}`;

  const rows = await db
    .select({ id: tools.id, repoFullName: tools.repoFullName })
    .from(tools)
    .where(and(eq(tools.published, true), isNotNull(tools.repoFullName)))
    .orderBy(sql`${tools.starsFetchedAt} asc nulls first`, asc(tools.id))
    .limit(limit);

  const startedAt = Date.now();
  const updates: Array<{ id: number; stars: number }> = [];
  const failedIds: number[] = [];
  let rateError: string | null = null;
  let lastFailureMessage: string | null = null;
  let failedCount = 0;
  for (const row of rows) {
    assertNotAborted(options.signal);
    const fullName = row.repoFullName;
    if (!fullName) continue;
    try {
      const repo = await fetchJson<GitHubRepo>(`https://api.github.com/repos/${fullName}`, {
        headers,
        signal: options.signal,
      });
      if (!repo || typeof repo !== "object" || !isValidStarCount(repo.stargazers_count)) {
        failedCount += 1;
        failedIds.push(row.id);
        lastFailureMessage = `无效的 stargazers_count（${fullName}）`;
        logger.warn("github_stars_repo_invalid_payload", {
          repo: fullName,
          stargazers_count: repo && typeof repo === "object" ? (repo.stargazers_count ?? null) : null,
        });
        continue;
      }
      updates.push({ id: row.id, stars: repo.stargazers_count });
    } catch (error) {
      if (options.signal?.aborted) throw abortError(options.signal);
      const status =
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        typeof error.status === "number"
          ? error.status
          : undefined;
      if (status === 403 || status === 429 || status === 401) {
        rateError = `GitHub 接口返回 ${status}，可能是请求额度用完了`;
        logger.warn("github_stars_rate_limited", {
          repo: fullName,
          status,
          refreshed_so_far: updates.length,
          total_queued: rows.length,
        });
        break;
      }
      failedCount += 1;
      failedIds.push(row.id);
      lastFailureMessage = errorMessage(error);
      logger.warn("github_stars_repo_fetch_failed", {
        repo: fullName,
        status: status ?? null,
        error: serializeError(error),
      });
    }
  }

  assertNotAborted(options.signal);
  const touched: Array<{ id: number; stars: number | null }> = [
    ...updates,
    ...failedIds.map((id) => ({ id, stars: null })),
  ];
  if (touched.length > 0) {
    assertNotAborted(options.signal);
    const valuesSql = sql.join(
      touched.map((u) =>
        u.stars === null ? sql`(${u.id}::integer, null::integer)` : sql`(${u.id}::integer, ${u.stars}::integer)`,
      ),
      sql`, `,
    );
    await db.execute(sql`
      update ${tools} as t
      set
        stars = coalesce(v.stars, t.stars),
        stars_fetched_at = ${options.now.toISOString()}::timestamptz
      from (values ${valuesSql}) as v(id, stars)
      where t.id = v.id
    `);
  }

  const outageError =
    !rateError && failedCount > 0 && updates.length === 0
      ? `GitHub 星标刷新全部失败（${failedCount}/${rows.length}）${lastFailureMessage ? `：${lastFailureMessage}` : ""}`
      : null;

  if (rows.length > 0) {
    const summaryFields = {
      queued: rows.length,
      refreshed: updates.length,
      failed: failedCount,
      rate_limited: Boolean(rateError),
      elapsed_ms: Date.now() - startedAt,
    };
    if (failedCount > 0 || rateError) {
      logger.warn("github_stars_refresh_summary", summaryFields);
    } else {
      logger.info("github_stars_refresh_summary", summaryFields);
    }
  }

  return { refreshed: updates.length, error: rateError ?? outageError };
}
