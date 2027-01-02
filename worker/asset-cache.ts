import type { Locale } from "@/lib/i18n/config";
import { serializeError, type Logger } from "@/lib/logger";
import type {
  AgentBenchmarkRecord,
  AgentDataProvider,
  AgentToolDetailRecord,
  StaticBenchmarksPayload,
  StaticToolsFullPayload,
} from "@/modules/agent-ready/types";
import type {
  StaticBlogPayload,
  StaticBlogRecord,
  StaticFeedPayload,
  StaticFeedRecord,
  StaticToolRecord,
  StaticToolsPayload,
} from "@/modules/static/types";
import {
  isAgentBenchmarkRecord,
  isAgentToolDetailRecord,
  isRecord,
  isStaticBlogRecord,
  isStaticFeedRecord,
  isStaticToolRecord,
} from "./asset-records";

export interface AssetsFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export class WorkerAssetLoadError extends Error {
  readonly assetPath: string;
  readonly upstreamStatus: number;

  constructor(message: string, assetPath: string, upstreamStatus: number, options?: ErrorOptions) {
    super(message, options);
    this.name = "WorkerAssetLoadError";
    this.assetPath = assetPath;
    this.upstreamStatus = upstreamStatus;
  }
}

type ArrayPropertyKey<TPayload, TItem> = {
  [K in keyof TPayload]: TPayload[K] extends readonly TItem[] ? K : never;
}[keyof TPayload] &
  string;

interface ToolDetailBundle {
  items: AgentToolDetailRecord[];
  bySlug: Map<string, AgentToolDetailRecord>;
}

interface ResolvedSlot<T> {
  entry: { value: T; expiresAt: number } | null;
}

interface RequestInFlightSlot<T> {
  promise: Promise<T> | null;
}

interface AssetsSnapshotCache {
  tools: ResolvedSlot<StaticToolRecord[]>;
  toolDetails: ResolvedSlot<ToolDetailBundle>;
  blogEn: ResolvedSlot<StaticBlogRecord[]>;
  blogZh: ResolvedSlot<StaticBlogRecord[]>;
  feed: ResolvedSlot<StaticFeedRecord[]>;
  benchmarks: ResolvedSlot<AgentBenchmarkRecord[]>;
}

interface RequestInFlightCache {
  tools: RequestInFlightSlot<StaticToolRecord[]>;
  toolDetails: RequestInFlightSlot<ToolDetailBundle>;
  blogEn: RequestInFlightSlot<StaticBlogRecord[]>;
  blogZh: RequestInFlightSlot<StaticBlogRecord[]>;
  feed: RequestInFlightSlot<StaticFeedRecord[]>;
  benchmarks: RequestInFlightSlot<AgentBenchmarkRecord[]>;
}

const SNAPSHOT_CACHE_TTL_MS = 5 * 60 * 1000;
const isolateSnapshotCaches = new WeakMap<AssetsFetcher, AssetsSnapshotCache>();

function createEmptyResolvedSlot<T>(): ResolvedSlot<T> {
  return { entry: null };
}

function createEmptyInFlightSlot<T>(): RequestInFlightSlot<T> {
  return { promise: null };
}

function getOrCreateSnapshotCache(assets: AssetsFetcher): AssetsSnapshotCache {
  let cache = isolateSnapshotCaches.get(assets);
  if (!cache) {
    cache = {
      tools: createEmptyResolvedSlot(),
      toolDetails: createEmptyResolvedSlot(),
      blogEn: createEmptyResolvedSlot(),
      blogZh: createEmptyResolvedSlot(),
      feed: createEmptyResolvedSlot(),
      benchmarks: createEmptyResolvedSlot(),
    };
    isolateSnapshotCaches.set(assets, cache);
  }
  return cache;
}

function createRequestInFlightCache(): RequestInFlightCache {
  return {
    tools: createEmptyInFlightSlot(),
    toolDetails: createEmptyInFlightSlot(),
    blogEn: createEmptyInFlightSlot(),
    blogZh: createEmptyInFlightSlot(),
    feed: createEmptyInFlightSlot(),
    benchmarks: createEmptyInFlightSlot(),
  };
}

async function fetchAssetJsonArray<TPayload extends object, TItem>(
  assets: AssetsFetcher,
  origin: string,
  assetPath: string,
  field: ArrayPropertyKey<TPayload, TItem>,
  isItem: (value: unknown) => value is TItem,
  log: Logger,
): Promise<TItem[]> {
  let response: Response;
  try {
    response = await assets.fetch(new Request(new URL(assetPath, origin), { method: "GET" }));
  } catch (error) {
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      error: serializeError(error),
    });
    throw new WorkerAssetLoadError(`Failed to fetch static asset ${assetPath}`, assetPath, 502, {
      cause: error,
    });
  }

  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      status: response.status,
    });
    throw new WorkerAssetLoadError(
      `Static asset ${assetPath} returned HTTP ${response.status}`,
      assetPath,
      response.status,
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch (error) {
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      status: response.status,
      reason: "invalid_json",
      error: serializeError(error),
    });
    throw new WorkerAssetLoadError(`Corrupt JSON in static asset ${assetPath}`, assetPath, 502, {
      cause: error,
    });
  }

  const rawItems = isRecord(parsed) ? parsed[field] : undefined;
  if (!Array.isArray(rawItems) || !rawItems.every(isItem)) {
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      status: response.status,
      reason: "invalid_shape",
      expected_field: field,
    });
    throw new WorkerAssetLoadError(
      `Unexpected JSON shape in static asset ${assetPath}: expected array field "${field}"`,
      assetPath,
      502,
    );
  }

  return rawItems;
}

function loadCachedSlot<T>(
  resolvedSlot: ResolvedSlot<T>,
  inFlightSlot: RequestInFlightSlot<T>,
  loader: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  if (resolvedSlot.entry && now < resolvedSlot.entry.expiresAt) {
    return Promise.resolve(resolvedSlot.entry.value);
  }
  if (inFlightSlot.promise) {
    return inFlightSlot.promise;
  }
  const pending = loader()
    .then((value) => {
      resolvedSlot.entry = {
        value,
        expiresAt: Date.now() + SNAPSHOT_CACHE_TTL_MS,
      };
      return value;
    })
    .finally(() => {
      if (inFlightSlot.promise === pending) {
        inFlightSlot.promise = null;
      }
    });
  inFlightSlot.promise = pending;
  return pending;
}

export function createAssetsDataProvider(
  assets: AssetsFetcher,
  origin: string,
  log: Logger,
): AgentDataProvider {
  const resolved = getOrCreateSnapshotCache(assets);
  const inFlight = createRequestInFlightCache();

  const getToolDetailBundle = () =>
    loadCachedSlot(resolved.toolDetails, inFlight.toolDetails, async () => {
      const items = await fetchAssetJsonArray<StaticToolsFullPayload, AgentToolDetailRecord>(
        assets,
        origin,
        "/data/tools-full.json",
        "tools",
        isAgentToolDetailRecord,
        log,
      );
      const bySlug = new Map<string, AgentToolDetailRecord>();
      for (const tool of items) {
        bySlug.set(tool.slug, tool);
      }
      return { items, bySlug };
    });

  return {
    getTools: () =>
      loadCachedSlot(resolved.tools, inFlight.tools, () =>
        fetchAssetJsonArray<StaticToolsPayload, StaticToolRecord>(
          assets,
          origin,
          "/data/tools.json",
          "tools",
          isStaticToolRecord,
          log,
        ),
      ),
    getToolDetails: async () => (await getToolDetailBundle()).items,
    getToolDetail: async (slug: string) => (await getToolDetailBundle()).bySlug.get(slug) ?? null,
    getBlogPosts: (locale: Locale) =>
      loadCachedSlot(
        locale === "zh" ? resolved.blogZh : resolved.blogEn,
        locale === "zh" ? inFlight.blogZh : inFlight.blogEn,
        () =>
          fetchAssetJsonArray<StaticBlogPayload, StaticBlogRecord>(
            assets,
            origin,
            locale === "zh" ? "/data/blog.zh.json" : "/data/blog.json",
            "posts",
            isStaticBlogRecord,
            log,
          ),
      ),
    getFeed: () =>
      loadCachedSlot(resolved.feed, inFlight.feed, () =>
        fetchAssetJsonArray<StaticFeedPayload, StaticFeedRecord>(
          assets,
          origin,
          "/data/feed.json",
          "items",
          isStaticFeedRecord,
          log,
        ),
      ),
    getBenchmarks: () =>
      loadCachedSlot(resolved.benchmarks, inFlight.benchmarks, () =>
        fetchAssetJsonArray<StaticBenchmarksPayload, AgentBenchmarkRecord>(
          assets,
          origin,
          "/data/benchmarks.json",
          "benchmarks",
          isAgentBenchmarkRecord,
          log,
        ),
      ),
  };
}
