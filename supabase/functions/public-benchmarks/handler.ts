import {
  AGGREGATE_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
} from "../_shared/contracts/benchmark-projections.ts";
import { createLogger, resolveRequestId, serializeError, type Logger } from "../_shared/logger.ts";
import {
  SnapshotInconsistentError,
  fetchAllViewPages,
  fetchPostgrestPage,
  withColumnFallbacks,
  type PublicBenchmarkView,
} from "./fetch-view.ts";
import {
  ALLOW_METHODS,
  CORS_HEADERS,
  CORS_PREFLIGHT_HEADERS,
  NO_STORE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  canonicalizeJsonValue,
  computeStrongEtag,
  errorResponse,
  matchesIfNoneMatch,
} from "./http.ts";
import { parsePublicBenchmarksQuery, type PublicBenchmarksQuery } from "./query.ts";
import { fetchSubmissionsPaged, resolveAggregateOrder } from "./submissions-page.ts";

export {
  AGGREGATE_PROJECTIONS,
  ALLOW_METHODS,
  CORS_HEADERS,
  CORS_PREFLIGHT_HEADERS,
  NO_STORE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  PUBLIC_SUBMISSION_PROJECTIONS,
  computeStrongEtag,
  matchesIfNoneMatch,
};

const PUBLIC_PAGE_SIZE = 1000;
const PUBLIC_BENCHMARK_ROW_CAP = 5000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
export const PUBLIC_BENCHMARKS_ISOLATE_CACHE_TTL_MS = 30_000;
const MAX_ISOLATE_CACHE_ENTRIES = 64;
const MAX_ISOLATE_CACHE_BYTES = 16 * 1024 * 1024;
const logger = createLogger("edge:public-benchmarks");

const AGGREGATE_ORDER =
  "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc,agent_id.asc,context_tier.asc,scenario_id.asc,scorer_version.asc";
const SUBMISSION_ORDER = "verified_at.desc,id.desc";

interface CachedSnapshotPayload {
  bodyBytes: Uint8Array<ArrayBuffer>;
  etag: string;
  expiresAt: number;
}

interface IsolateCacheBucket {
  entries: Map<string, CachedSnapshotPayload>;
  totalBytes: number;
}

const isolateResponseCaches = new WeakMap<typeof fetch, IsolateCacheBucket>();
const isolateInFlightLoads = new WeakMap<typeof fetch, Map<string, Promise<CachedSnapshotPayload>>>();

function getResponseCacheBucket(key: typeof fetch): IsolateCacheBucket {
  let bucket = isolateResponseCaches.get(key);
  if (!bucket) {
    bucket = { entries: new Map(), totalBytes: 0 };
    isolateResponseCaches.set(key, bucket);
  }
  return bucket;
}

function getInFlightBucket(key: typeof fetch): Map<string, Promise<CachedSnapshotPayload>> {
  let bucket = isolateInFlightLoads.get(key);
  if (!bucket) {
    bucket = new Map();
    isolateInFlightLoads.set(key, bucket);
  }
  return bucket;
}

function isIsolateCacheableQuery(query: PublicBenchmarksQuery): boolean {
  if (query.scope === "aggregates") return true;
  return query.q === null && query.before === null;
}

function makeResponseCacheKey(
  baseUrl: string,
  anonKey: string,
  pageSize: number,
  rowCap: number,
  query: PublicBenchmarksQuery,
): string {
  return JSON.stringify([
    baseUrl,
    anonKey,
    pageSize,
    rowCap,
    query.scope,
    query.suite,
    query.hardwareClass,
    query.artifactId,
    query.engine,
    query.scope === "aggregates" ? null : query.before,
    query.scope === "aggregates" ? null : query.q,
    query.page,
    query.pageSize,
    query.excludeSmoke,
    query.offset,
  ]);
}

function pruneExpiredCacheEntries(bucket: IsolateCacheBucket, now: number): void {
  for (const [key, entry] of bucket.entries) {
    if (now >= entry.expiresAt) {
      bucket.entries.delete(key);
      bucket.totalBytes = Math.max(0, bucket.totalBytes - entry.bodyBytes.byteLength);
    }
  }
}

function readCachedPayload(
  bucket: IsolateCacheBucket,
  key: string,
  now: number,
): CachedSnapshotPayload | null {
  const cached = bucket.entries.get(key);
  if (!cached) return null;
  if (now >= cached.expiresAt) {
    bucket.entries.delete(key);
    bucket.totalBytes = Math.max(0, bucket.totalBytes - cached.bodyBytes.byteLength);
    return null;
  }
  bucket.entries.delete(key);
  bucket.entries.set(key, cached);
  return cached;
}

function storeCachedPayload(
  bucket: IsolateCacheBucket,
  key: string,
  value: CachedSnapshotPayload,
  now: number,
  maxBytes: number,
): void {
  pruneExpiredCacheEntries(bucket, now);
  const entryBytes = value.bodyBytes.byteLength;
  const previous = bucket.entries.get(key);
  if (previous) {
    bucket.entries.delete(key);
    bucket.totalBytes = Math.max(0, bucket.totalBytes - previous.bodyBytes.byteLength);
  }
  if (entryBytes > maxBytes) {
    return;
  }
  while (
    bucket.entries.size >= MAX_ISOLATE_CACHE_ENTRIES ||
    bucket.totalBytes + entryBytes > maxBytes
  ) {
    const oldest = bucket.entries.entries().next().value;
    if (!oldest) break;
    bucket.entries.delete(oldest[0]);
    bucket.totalBytes = Math.max(0, bucket.totalBytes - oldest[1].bodyBytes.byteLength);
  }
  bucket.entries.set(key, value);
  bucket.totalBytes += entryBytes;
}

function buildSuccessResponse(
  snapshot: Pick<CachedSnapshotPayload, "bodyBytes" | "etag">,
  ifNoneMatch: string | null,
  headOnly: boolean,
  requestId: string,
): Response {
  if (matchesIfNoneMatch(ifNoneMatch, snapshot.etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ...CORS_HEADERS,
        ETag: snapshot.etag,
        "Cache-Control": PUBLIC_CACHE_CONTROL,
        Vary: "Accept-Encoding",
        "X-Request-Id": requestId,
      },
    });
  }

  return new Response(headOnly ? null : snapshot.bodyBytes, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": PUBLIC_CACHE_CONTROL,
      ETag: snapshot.etag,
      Vary: "Accept-Encoding",
      "X-Request-Id": requestId,
    },
  });
}

async function computeFreshSnapshot(params: {
  baseUrl: string;
  anonKey: string;
  query: PublicBenchmarksQuery;
  fetchImpl: typeof fetch;
  pageSize: number;
  rowCap: number;
  timeoutMs: number;
  cacheTtlMs: number;
  nowFn: () => number;
  log: Logger;
}): Promise<CachedSnapshotPayload> {
  let aggregates: { rows: unknown[]; total: number } = { rows: [], total: 0 };
  let submissions: { rows: unknown[]; total: number } = { rows: [], total: 0 };
  let pagedMeta: { page: number; pageSize: number; snapshotBefore: string | null } | null = null;

  const fetchView = (view: PublicBenchmarkView, projections: readonly string[], order: string) =>
    withColumnFallbacks(view, projections, params.log, (columns) =>
      fetchAllViewPages({
        baseUrl: params.baseUrl,
        anonKey: params.anonKey,
        view,
        columns,
        order: view === "public_community_aggregates" ? resolveAggregateOrder(columns, order) : order,
        query: params.query,
        fetchImpl: params.fetchImpl,
        pageSize: params.pageSize,
        rowCap: params.rowCap,
        timeoutMs: params.timeoutMs,
        log: params.log,
      }),
    );

  if (params.query.scope === "submissions" && params.query.page !== null) {
    const paged = await withColumnFallbacks(
      "public_benchmark_submissions",
      PUBLIC_SUBMISSION_PROJECTIONS,
      params.log,
      (columns) =>
        fetchSubmissionsPaged({
          columns,
          order: SUBMISSION_ORDER,
          query: params.query,
          fetchPage: (from, to) =>
            fetchPostgrestPage({
              baseUrl: params.baseUrl,
              anonKey: params.anonKey,
              view: "public_benchmark_submissions",
              columns,
              order: SUBMISSION_ORDER,
              query: params.query,
              from,
              to,
              withCount: true,
              fetchImpl: params.fetchImpl,
              timeoutMs: params.timeoutMs,
            }),
        }),
    );
    submissions = { rows: paged.rows, total: paged.total };
    pagedMeta = {
      page: paged.page,
      pageSize: paged.pageSize,
      snapshotBefore: paged.snapshotBefore,
    };
  } else {
    [aggregates, submissions] = await Promise.all([
      params.query.scope === "submissions"
        ? Promise.resolve({ rows: [], total: 0 })
        : fetchView("public_community_aggregates", AGGREGATE_PROJECTIONS, AGGREGATE_ORDER),
      params.query.scope === "aggregates"
        ? Promise.resolve({ rows: [], total: 0 })
        : fetchView("public_benchmark_submissions", PUBLIC_SUBMISSION_PROJECTIONS, SUBMISSION_ORDER),
    ]);
  }

  const payload: Record<string, unknown> = {
    aggregates: canonicalizeJsonValue(aggregates.rows),
    submissions: canonicalizeJsonValue(submissions.rows),
    aggregateTotal: aggregates.total,
    submissionTotal: submissions.total,
  };
  if (pagedMeta) {
    payload.page = pagedMeta.page;
    payload.pageSize = pagedMeta.pageSize;
    payload.snapshotBefore = pagedMeta.snapshotBefore;
  }
  const bodyText = JSON.stringify(payload);
  const encoded = new TextEncoder().encode(bodyText);
  const bodyBytes = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  bodyBytes.set(encoded);
  const etag = await computeStrongEtag(bodyBytes);
  return {
    bodyBytes,
    etag,
    expiresAt: params.nowFn() + params.cacheTtlMs,
  };
}

function handleSnapshotError(
  err: unknown,
  headOnly: boolean,
  requestId: string,
  startedAt: number,
  log: Logger,
): Response {
  if (err instanceof SnapshotInconsistentError) {
    log.error("public_benchmarks_snapshot_inconsistent", {
      view: err.view,
      reason: err.reason,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return errorResponse(503, "snapshot_inconsistent", { headOnly, requestId });
  }
  log.error("public_benchmarks_upstream_failed", {
    elapsed_ms: Date.now() - startedAt,
    error: serializeError(err),
  });
  return errorResponse(502, "upstream_unavailable", { headOnly, requestId });
}

export interface PublicBenchmarksQueryDeps {
  pageSize?: number;
  rowCap?: number;
  timeoutMs?: number;
}

export interface PublicBenchmarksCacheDeps {
  cacheTtlMs?: number;
  cacheMaxBytes?: number;
  now?: () => number;
}

export interface PublicBenchmarksHandlerDeps
  extends PublicBenchmarksQueryDeps,
    PublicBenchmarksCacheDeps {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  fetchImpl?: typeof fetch;
}

export async function handlePublicBenchmarksRequest(
  req: Request,
  deps: PublicBenchmarksHandlerDeps,
): Promise<Response> {
  const requestId = resolveRequestId(req.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_PREFLIGHT_HEADERS,
        "X-Request-Id": requestId,
      },
    });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return errorResponse(405, "method_not_allowed", {
      requestId,
      extraHeaders: { Allow: ALLOW_METHODS },
    });
  }

  const headOnly = req.method === "HEAD";
  const rawUrl = deps.supabaseUrl?.trim() ?? "";
  const anonKey = deps.supabaseAnonKey?.trim() ?? "";
  if (!rawUrl || !anonKey) {
    log.error("public_benchmarks_not_configured", { elapsed_ms: Date.now() - startedAt });
    return errorResponse(503, "service_unavailable", { headOnly, requestId });
  }

  let baseUrl: string;
  try {
    baseUrl = new URL(rawUrl).toString().replace(/\/+$/, "");
  } catch {
    log.error("public_benchmarks_invalid_url", { elapsed_ms: Date.now() - startedAt });
    return errorResponse(503, "service_unavailable", { headOnly, requestId });
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const pageSize =
    typeof deps.pageSize === "number" && deps.pageSize > 0
      ? Math.floor(deps.pageSize)
      : PUBLIC_PAGE_SIZE;
  const baseCap =
    typeof deps.rowCap === "number" && deps.rowCap > 0
      ? Math.floor(deps.rowCap)
      : PUBLIC_BENCHMARK_ROW_CAP;
  const query = parsePublicBenchmarksQuery(req.url, baseCap);
  if (query.unsupportedSuite) {
    return errorResponse(400, "unsupported_suite", { headOnly, requestId });
  }
  const rowCap = query.rowCapOverride ?? baseCap;
  const timeoutMs =
    typeof deps.timeoutMs === "number" && deps.timeoutMs > 0
      ? Math.floor(deps.timeoutMs)
      : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const cacheTtlMs =
    deps.cacheTtlMs !== undefined
      ? Math.max(0, Math.floor(deps.cacheTtlMs))
      : deps.fetchImpl === undefined
        ? PUBLIC_BENCHMARKS_ISOLATE_CACHE_TTL_MS
        : 0;
  const cacheMaxBytes =
    deps.cacheMaxBytes !== undefined
      ? Math.max(0, Math.floor(deps.cacheMaxBytes))
      : MAX_ISOLATE_CACHE_BYTES;
  const nowFn = deps.now ?? Date.now;
  const ifNoneMatch = req.headers.get("if-none-match");

  if (cacheTtlMs > 0 && isIsolateCacheableQuery(query)) {
    const cacheBucket = getResponseCacheBucket(fetchImpl);
    const cacheKey = makeResponseCacheKey(baseUrl, anonKey, pageSize, rowCap, query);
    const cached = readCachedPayload(cacheBucket, cacheKey, nowFn());
    if (cached) {
      return buildSuccessResponse(cached, ifNoneMatch, headOnly, requestId);
    }

    const inFlightBucket = getInFlightBucket(fetchImpl);
    let pending = inFlightBucket.get(cacheKey);
    if (!pending) {
      const created = computeFreshSnapshot({
        baseUrl,
        anonKey,
        query,
        fetchImpl,
        pageSize,
        rowCap,
        timeoutMs,
        cacheTtlMs,
        nowFn,
        log,
      })
        .then((snapshot) => {
          storeCachedPayload(cacheBucket, cacheKey, snapshot, nowFn(), cacheMaxBytes);
          return snapshot;
        })
        .finally(() => {
          if (inFlightBucket.get(cacheKey) === created) {
            inFlightBucket.delete(cacheKey);
          }
        });
      inFlightBucket.set(cacheKey, created);
      pending = created;
    }

    try {
      const snapshot = await pending;
      return buildSuccessResponse(snapshot, ifNoneMatch, headOnly, requestId);
    } catch (err) {
      return handleSnapshotError(err, headOnly, requestId, startedAt, log);
    }
  }

  try {
    const snapshot = await computeFreshSnapshot({
      baseUrl,
      anonKey,
      query,
      fetchImpl,
      pageSize,
      rowCap,
      timeoutMs,
      cacheTtlMs: 0,
      nowFn,
      log,
    });
    return buildSuccessResponse(snapshot, ifNoneMatch, headOnly, requestId);
  } catch (err) {
    return handleSnapshotError(err, headOnly, requestId, startedAt, log);
  }
}
