import { serializeError, type Logger } from "../_shared/logger.ts";
import { isRecord, parseContentRangeTotal, parsePostgrestErrorBody } from "./http.ts";
import { applyPostgrestFilters, type PublicBenchmarksQuery } from "./query.ts";

const MAX_PAGINATION_ATTEMPTS = 2;

export type PublicBenchmarkView = "public_community_aggregates" | "public_benchmark_submissions";

export interface PageResult {
  rows: unknown[];
  count: number | null;
}

export class SnapshotInconsistentError extends Error {
  readonly view: PublicBenchmarkView;
  readonly reason: string;
  constructor(view: PublicBenchmarkView, reason: string) {
    super(`snapshot_inconsistent:${view}:${reason}`);
    this.name = "SnapshotInconsistentError";
    this.view = view;
    this.reason = reason;
  }
}

export class UpstreamQueryError extends Error {
  readonly isMissingColumn: boolean;
  readonly status?: number;
  constructor(message: string, options?: { isMissingColumn?: boolean; status?: number; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "UpstreamQueryError";
    this.isMissingColumn = Boolean(options?.isMissingColumn);
    this.status = options?.status;
  }
}

function rowIdentityKey(view: PublicBenchmarkView, row: unknown): string | null {
  if (!isRecord(row)) return null;
  if (view === "public_benchmark_submissions") {
    return row.id !== undefined && row.id !== null ? String(row.id) : null;
  }
  if (typeof row.artifact_id === "string") {
    const agentMetrics = isRecord(row.median_agent_metrics) ? row.median_agent_metrics : null;
    const launchConfig = isRecord(row.recommended_launch_config)
      ? row.recommended_launch_config
      : null;
    const contextTier =
      row.context_tier ??
      agentMetrics?.context_tier ??
      (row.suite === "agent-interaction" ? (launchConfig?.context_size ?? null) : null);
    const scenarioId =
      (typeof row.scenario_id === "string" && row.scenario_id.trim()) ||
      (typeof agentMetrics?.scenario_id === "string" && agentMetrics.scenario_id.trim()) ||
      "";
    return JSON.stringify([
      row.artifact_id,
      row.hardware_class ?? "",
      row.engine ?? "",
      row.backend ?? "",
      row.suite ?? "",
      row.bundle_version ?? "",
      row.scorer_version ?? "",
      row.reasoning_mode ?? "",
      row.speed_metric ?? "",
      row.agent_id ?? "",
      contextTier ?? "",
      scenarioId,
    ]);
  }
  return row.id !== undefined && row.id !== null ? JSON.stringify(["id", row.id]) : null;
}

function isNewApiKey(key: string): boolean {
  return key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");
}

function isMissingColumnErrorPayload(code: unknown, message: string): boolean {
  return code === "42703" || /column .* does not exist|42703/i.test(message);
}

export async function fetchPostgrestPage(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  from: number;
  to: number;
  withCount: boolean;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<PageResult> {
  const url = new URL(`${params.baseUrl}/rest/v1/${params.view}`);
  url.searchParams.set("select", params.columns.replace(/\s+/g, ""));
  applyPostgrestFilters(url, params.query, params.view, params.columns);
  url.searchParams.set("order", params.order);
  url.searchParams.set("offset", String(params.from));
  url.searchParams.set("limit", String(params.to - params.from + 1));

  const headers = new Headers({
    Accept: "application/json",
    apikey: params.anonKey,
  });
  if (!isNewApiKey(params.anonKey)) {
    headers.set("Authorization", `Bearer ${params.anonKey}`);
  }
  if (params.withCount) {
    headers.set("Prefer", "count=exact");
  }

  let res: Response;
  try {
    res = await params.fetchImpl(url.toString(), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(params.timeoutMs),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const detail = err instanceof Error ? err.message : String(err);
    throw new UpstreamQueryError(
      isTimeout ? `timeout:${params.view}:${params.timeoutMs}ms` : `fetch_failed:${params.view}:${detail}`,
      { cause: err },
    );
  }

  const rawText = await res.text();
  if (!res.ok) {
    const { code, message } = parsePostgrestErrorBody(rawText, res.status);
    if (res.status === 416 && code === "PGRST103") {
      const rangeTotal = parseContentRangeTotal(res.headers.get("content-range"));
      if (rangeTotal !== null && params.from >= rangeTotal) {
        return { rows: [], count: params.withCount ? rangeTotal : null };
      }
    }
    throw new UpstreamQueryError(message, {
      isMissingColumn: isMissingColumnErrorPayload(code, message),
      status: res.status,
    });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch (err) {
    throw new UpstreamQueryError(`invalid_json:${params.view}`, { status: res.status, cause: err });
  }
  if (!Array.isArray(parsedBody)) {
    throw new UpstreamQueryError(`unexpected_shape:${params.view}`, { status: res.status });
  }

  return {
    rows: parsedBody,
    count: params.withCount ? parseContentRangeTotal(res.headers.get("content-range")) : null,
  };
}

async function fetchViewPagesOnce(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  fetchImpl: typeof fetch;
  pageSize: number;
  rowCap: number;
  timeoutMs: number;
}): Promise<{ rows: unknown[]; total: number }> {
  const rows: unknown[] = [];
  const seenKeys = new Set<string>();
  const startOffset = params.query.offset;
  let total: number | null = null;
  let from = startOffset;

  while (rows.length < params.rowCap) {
    const remaining = params.rowCap - rows.length;
    const to = from + Math.min(params.pageSize, remaining) - 1;
    const page = await fetchPostgrestPage({
      baseUrl: params.baseUrl,
      anonKey: params.anonKey,
      view: params.view,
      columns: params.columns,
      order: params.order,
      query: params.query,
      from,
      to,
      withCount: true,
      fetchImpl: params.fetchImpl,
      timeoutMs: params.timeoutMs,
    });

    if (page.count !== null) {
      if (total === null) {
        total = page.count;
      } else if (page.count !== total) {
        throw new SnapshotInconsistentError(params.view, `total_changed:${total}->${page.count}`);
      }
    }

    const expectedAfterOffset =
      total !== null ? Math.min(Math.max(0, total - startOffset), params.rowCap) : null;

    if (page.rows.length === 0) {
      if (expectedAfterOffset !== null && rows.length < expectedAfterOffset) {
        throw new SnapshotInconsistentError(
          params.view,
          `premature_eof:${rows.length}/${expectedAfterOffset}`,
        );
      }
      break;
    }

    if (total !== null && from + page.rows.length > total) {
      throw new SnapshotInconsistentError(
        params.view,
        `row_count_exceeds_total:${from + page.rows.length}>${total}`,
      );
    }

    for (const row of page.rows) {
      const key = rowIdentityKey(params.view, row);
      if (key !== null) {
        if (seenKeys.has(key)) {
          throw new SnapshotInconsistentError(params.view, `duplicate_row:${key}`);
        }
        seenKeys.add(key);
      }
      if (rows.length < params.rowCap) {
        rows.push(row);
      }
    }

    from += page.rows.length;
    if (expectedAfterOffset !== null && rows.length >= expectedAfterOffset) {
      break;
    }
  }

  return { rows, total: total !== null ? Math.max(total, rows.length) : rows.length };
}

export async function fetchAllViewPages(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  fetchImpl: typeof fetch;
  pageSize: number;
  rowCap: number;
  timeoutMs: number;
  log: Logger;
}): Promise<{ rows: unknown[]; total: number }> {
  let result: { rows: unknown[]; total: number } | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      result = await fetchViewPagesOnce(params);
      break;
    } catch (err) {
      if (!(err instanceof SnapshotInconsistentError) || attempt >= MAX_PAGINATION_ATTEMPTS) {
        throw err;
      }
      params.log.warn("public_benchmarks_pagination_retry", {
        view: params.view,
        attempt,
        reason: err.reason,
      });
    }
  }

  const remainingAfterOffset = Math.max(0, result.total - params.query.offset);
  if (result.rows.length >= params.rowCap && remainingAfterOffset > result.rows.length) {
    params.log.warn("public_benchmarks_row_cap_reached", {
      view: params.view,
      returned: result.rows.length,
      total: result.total,
      row_cap: params.rowCap,
    });
  }
  return result;
}

export async function withColumnFallbacks<T>(
  view: PublicBenchmarkView,
  projections: readonly string[],
  log: Logger,
  run: (columns: string) => Promise<T>,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run(projections[i]);
    } catch (err) {
      const canFallback = err instanceof UpstreamQueryError && err.isMissingColumn;
      if (i >= projections.length - 1 || !canFallback) throw err;
      log.warn("public_benchmarks_column_fallback", {
        view,
        from_index: i,
        to_index: i + 1,
        error: serializeError(err),
      });
    }
  }
}
