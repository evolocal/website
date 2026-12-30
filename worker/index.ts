import type { Locale } from "@/lib/i18n/config";
import {
  createLogger,
  resolveRequestId,
  serializeError,
  withRequestId,
  type Logger,
} from "@/lib/logger";
import {
  acceptsMarkdown,
  buildMarkdownResponseHeaders,
  DISCOVERY_LINK_HEADER,
  parseMarkdownRoute,
  withSecurityHeaders,
} from "@/modules/agent-ready/constants";
import { buildMcpServerCard } from "@/modules/agent-ready/discovery";
import { handleMcpRequest } from "@/modules/agent-ready/mcp";
import { handleAgentSearchRequest } from "@/modules/agent-ready/search";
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

declare const __EVOLOCAL_STATIC_NOINDEX__: string | undefined;

export interface AssetsFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsFetcher;
  SITE_URL?: string;
  STATIC_NOINDEX?: string;
}

export interface WorkerFetchOptions {
  requestId?: string;
  slowThresholdMs?: number;
}

const logger = createLogger("worker:edge");
const SLOW_REQUEST_THRESHOLD_MS = 1000;

class WorkerAssetLoadError extends Error {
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

function isMarkdownAssetContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    mediaType === "text/markdown" ||
    mediaType === "text/x-markdown" ||
    mediaType === "text/plain"
  );
}

async function loadAssetJsonArray<TPayload extends object, TItem>(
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

function createAssetsDataProvider(
  assets: AssetsFetcher,
  origin: string,
  log: Logger,
): AgentDataProvider {
  let toolsPromise: Promise<StaticToolRecord[]> | null = null;
  let toolDetailsPromise: Promise<AgentToolDetailRecord[]> | null = null;
  let feedPromise: Promise<StaticFeedRecord[]> | null = null;
  let benchmarksPromise: Promise<AgentBenchmarkRecord[]> | null = null;
  const blogPromises: Partial<Record<Locale, Promise<StaticBlogRecord[]>>> = {};

  const getToolDetails = () => {
    toolDetailsPromise ??= loadAssetJsonArray<StaticToolsFullPayload, AgentToolDetailRecord>(
      assets,
      origin,
      "/data/tools-full.json",
      "tools",
      isAgentToolDetailRecord,
      log,
    );
    return toolDetailsPromise;
  };

  return {
    getTools: () => {
      toolsPromise ??= loadAssetJsonArray<StaticToolsPayload, StaticToolRecord>(
        assets,
        origin,
        "/data/tools.json",
        "tools",
        isStaticToolRecord,
        log,
      );
      return toolsPromise;
    },
    getToolDetails,
    getToolDetail: async (slug: string) => {
      const details = await getToolDetails();
      return details.find((tool) => tool.slug === slug) ?? null;
    },
    getBlogPosts: (locale: Locale) => {
      const existing = blogPromises[locale];
      if (existing) return existing;
      const path = locale === "zh" ? "/data/blog.zh.json" : "/data/blog.json";
      const created = loadAssetJsonArray<StaticBlogPayload, StaticBlogRecord>(
        assets,
        origin,
        path,
        "posts",
        isStaticBlogRecord,
        log,
      );
      blogPromises[locale] = created;
      return created;
    },
    getFeed: () => {
      feedPromise ??= loadAssetJsonArray<StaticFeedPayload, StaticFeedRecord>(
        assets,
        origin,
        "/data/feed.json",
        "items",
        isStaticFeedRecord,
        log,
      );
      return feedPromise;
    },
    getBenchmarks: () => {
      benchmarksPromise ??= loadAssetJsonArray<StaticBenchmarksPayload, AgentBenchmarkRecord>(
        assets,
        origin,
        "/data/benchmarks.json",
        "benchmarks",
        isAgentBenchmarkRecord,
        log,
      );
      return benchmarksPromise;
    },
  };
}

function appendVaryAccept(existing: string | null): string {
  if (!existing) return "Accept";
  const parts = existing.split(",").map((part) => part.trim().toLowerCase());
  return parts.includes("accept") ? existing : `${existing}, Accept`;
}

async function serveAssetWithDiscoveryHeaders(
  assets: AssetsFetcher,
  request: Request,
  includeLinkHeader: boolean,
): Promise<Response> {
  const response = await assets.fetch(request);
  const contentType = response.headers.get("Content-Type") ?? "";
  if (!contentType.includes("text/html")) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set("Vary", appendVaryAccept(headers.get("Vary")));
  if (includeLinkHeader && !headers.has("Link")) {
    headers.set("Link", DISCOVERY_LINK_HEADER);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function tryServeMarkdownMirror(
  assets: AssetsFetcher,
  origin: string,
  assetPath: string,
  method: string,
  log: Logger,
): Promise<Response | null> {
  let assetResponse: Response;
  try {
    assetResponse = await assets.fetch(new Request(new URL(assetPath, origin), { method: "GET" }));
  } catch (error) {
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      error: serializeError(error),
    });
    throw new WorkerAssetLoadError(`Failed to fetch markdown asset ${assetPath}`, assetPath, 502, {
      cause: error,
    });
  }

  if (assetResponse.status >= 500) {
    void assetResponse.body?.cancel().catch(() => {});
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      status: assetResponse.status,
    });
    throw new WorkerAssetLoadError(
      `Markdown asset ${assetPath} returned HTTP ${assetResponse.status}`,
      assetPath,
      assetResponse.status,
    );
  }

  if (!assetResponse.ok) {
    void assetResponse.body?.cancel().catch(() => {});
    return null;
  }

  const contentType = assetResponse.headers.get("Content-Type");
  if (!isMarkdownAssetContentType(contentType)) {
    void assetResponse.body?.cancel().catch(() => {});
    log.warn("worker_markdown_mirror_unexpected_content_type", {
      asset_path: assetPath,
      content_type: contentType ?? "",
    });
    return null;
  }

  const markdown = await assetResponse.text();
  const headers = buildMarkdownResponseHeaders(markdown);
  return new Response(method === "HEAD" ? null : markdown, {
    status: 200,
    headers,
  });
}

async function routeWorkerRequest(
  request: Request,
  env: WorkerEnv,
  url: URL,
  log: Logger,
): Promise<Response> {
  const origin = env.SITE_URL ? env.SITE_URL.replace(/\/+$/, "") : url.origin;
  const pathname = url.pathname;

  if (pathname === "/.well-known/search") {
    const provider = createAssetsDataProvider(env.ASSETS, url.origin, log);
    return handleAgentSearchRequest(request, provider, origin);
  }

  if (pathname === "/mcp") {
    const provider = createAssetsDataProvider(env.ASSETS, url.origin, log);
    return handleMcpRequest(request, provider, origin);
  }

  if (
    pathname === "/mcp/server-card" &&
    (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS")
  ) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        },
      });
    }
    const body = JSON.stringify(buildMcpServerCard(origin), null, 2);
    return new Response(request.method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        "Content-Type": "application/mcp-server-card+json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  if (request.method === "GET" || request.method === "HEAD") {
    const target = parseMarkdownRoute(pathname);
    const wantsMarkdown = pathname.endsWith(".md") || acceptsMarkdown(request.headers.get("Accept"));
    if (target && wantsMarkdown) {
      const mdResponse = await tryServeMarkdownMirror(
        env.ASSETS,
        url.origin,
        target.assetPath,
        request.method,
        log,
      );
      if (mdResponse) return mdResponse;
      if (pathname.endsWith(".md")) {
        return new Response(request.method === "HEAD" ? null : "Not Found", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            Vary: "Accept",
          },
        });
      }
    }
    return serveAssetWithDiscoveryHeaders(env.ASSETS, request, target !== null);
  }

  return env.ASSETS.fetch(request);
}

function resolveNoindex(env: WorkerEnv): boolean {
  if (env.STATIC_NOINDEX !== undefined) {
    return env.STATIC_NOINDEX === "1";
  }
  return typeof __EVOLOCAL_STATIC_NOINDEX__ === "string" && __EVOLOCAL_STATIC_NOINDEX__ === "1";
}

export async function handleWorkerFetch(
  request: Request,
  env: WorkerEnv,
  options?: WorkerFetchOptions,
): Promise<Response> {
  const requestId = options?.requestId ?? resolveRequestId(request.headers);
  const startedAt = Date.now();
  const slowThresholdMs = options?.slowThresholdMs ?? SLOW_REQUEST_THRESHOLD_MS;
  const url = new URL(request.url);
  const log = logger.child({ request_id: requestId });

  const noindex = resolveNoindex(env);

  try {
    const response = await routeWorkerRequest(request, env, url, log);
    const tagged = withSecurityHeaders(withRequestId(response, requestId), noindex);
    const elapsedMs = Date.now() - startedAt;
    if (tagged.status >= 500) {
      log.error("worker_http_5xx", { method: request.method, path: url.pathname, status: tagged.status, elapsed_ms: elapsedMs });
    } else if (elapsedMs >= slowThresholdMs) {
      log.warn("worker_slow_request", { method: request.method, path: url.pathname, status: tagged.status, elapsed_ms: elapsedMs });
    }
    return tagged;
  } catch (error) {
    if (error instanceof WorkerAssetLoadError) {
      log.error("worker_asset_unavailable", {
        method: request.method,
        path: url.pathname,
        asset_path: error.assetPath,
        upstream_status: error.upstreamStatus,
        status: 503,
        elapsed_ms: Date.now() - startedAt,
      });
      return withSecurityHeaders(
        new Response(
          request.method === "HEAD"
            ? null
            : JSON.stringify({ error: "Service Unavailable", code: "asset_unavailable", requestId }),
          {
            status: 503,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Expose-Headers": "X-Request-Id",
              "X-Request-Id": requestId,
            },
          },
        ),
        noindex,
      );
    }
    throw error;
  }
}

const worker = {
  fetch: async (request: Request, env: WorkerEnv): Promise<Response> => {
    const requestId = resolveRequestId(request.headers);
    const startedAt = Date.now();
    try {
      return await handleWorkerFetch(request, env, { requestId });
    } catch (error) {
      let pathname = request.url;
      try {
        pathname = new URL(request.url).pathname;
      } catch {
      }
      logger.error("worker_unhandled_error", {
        request_id: requestId,
        method: request.method,
        path: pathname,
        elapsed_ms: Date.now() - startedAt,
        error: serializeError(error),
      });
      return withSecurityHeaders(
        new Response(JSON.stringify({ error: "Internal Server Error", requestId }), {
          status: 500,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "X-Request-Id",
            "X-Request-Id": requestId,
          },
        }),
        resolveNoindex(env),
      );
    }
  },
};

export default worker;
