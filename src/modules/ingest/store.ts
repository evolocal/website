import { and, asc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";

import { feedItems, tools, type Database } from "@/db";
import { createLogger, serializeError } from "@/lib/logger";

import { fetchJson } from "./http";

const DAY_MS = 86_400_000;
const TITLE_WINDOW_DAYS = 14;
const TITLE_LOOKUP_CHUNK = 500;
const logger = createLogger("ingest:stars");

export async function findRecentTitleKeys(
  db: Database,
  titleKeys: Array<string | null | undefined>,
  now: Date,
): Promise<Set<string>> {
  const unique = [...new Set(titleKeys.filter((key): key is string => typeof key === "string" && key.length > 0))];
  const seen = new Set<string>();
  if (unique.length === 0) return seen;

  const cutoff = new Date(now.getTime() - TITLE_WINDOW_DAYS * DAY_MS);
  for (let i = 0; i < unique.length; i += TITLE_LOOKUP_CHUNK) {
    const chunk = unique.slice(i, i + TITLE_LOOKUP_CHUNK);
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
  stargazers_count?: number;
}

export async function refreshStars(
  db: Database,
  options: { now: Date; githubToken?: string | null },
): Promise<{ refreshed: number; error: string | null }> {
  // 未鉴权 GitHub REST API 限额 60 req/hr，无 token 时缩减单轮批量。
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
  let rateError: string | null = null;
  let failedCount = 0;
  for (const row of rows) {
    const fullName = row.repoFullName as string;
    try {
      const repo = await fetchJson<GitHubRepo>(`https://api.github.com/repos/${fullName}`, { headers });
      if (typeof repo.stargazers_count !== "number") continue;
      updates.push({ id: row.id, stars: repo.stargazers_count });
    } catch (error) {
      const status = (error as { status?: number }).status;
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
      logger.warn("github_stars_repo_fetch_failed", {
        repo: fullName,
        status: status ?? null,
        error: serializeError(error),
      });
    }
  }

  if (updates.length > 0) {
    const valuesSql = sql.join(
      updates.map((u) => sql`(${u.id}::integer, ${u.stars}::integer)`),
      sql`, `,
    );
    await db.execute(sql`
      update ${tools} as t
      set stars = v.stars, stars_fetched_at = ${options.now.toISOString()}::timestamptz
      from (values ${valuesSql}) as v(id, stars)
      where t.id = v.id
    `);
  }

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

  return { refreshed: updates.length, error: rateError };
}
