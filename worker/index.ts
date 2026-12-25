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

export interface AssetsFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsFetcher;
  SITE_URL?: string;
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

async function loadAssetJson<T>(
  assets: AssetsFetcher,
  origin: string,
  assetPath: string,
  log: Logger,
): Promise<T | null> {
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
    log.error("worker_asset_load_failed", {
      asset_path: assetPath,
      status: response.status,
    });
    if (response.status === 404) return null;
    throw new WorkerAssetLoadError(
      `Static asset ${assetPath} returned HTTP ${response.status}`,
      assetPath,
      response.status,
    );
  }

  try {
    return (await response.json()) as T;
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

  return {
    getTools() {
      toolsPromise ??= loadAssetJson<StaticToolsPayload>(assets, origin, "/data/tools.json", log).then(
        (payload) => payload?.tools ?? [],
      );
      return toolsPromise;
    },
    getToolDetails() {
      toolDetailsPromise ??= loadAssetJson<StaticToolsFullPayload>(
        assets,
        origin,
        "/data/tools-full.json",
        log,
      ).then((payload) => payload?.tools ?? []);
      return toolDetailsPromise;
    },
    async getToolDetail(slug: string) {
      const details = await this.getToolDetails();
      return details.find((tool) => tool.slug === slug) ?? null;
    },
    getBlogPosts(locale: Locale) {
      const path = locale === "zh" ? "/data/blog.zh.json" : "/data/blog.json";
      blogPromises[locale] ??= loadAssetJson<StaticBlogPayload>(assets, origin, path, log).then(
        (payload) => payload?.posts ?? [],
      );
      return blogPromises[locale]!;
    },
    getFeed() {
      feedPromise ??= loadAssetJson<StaticFeedPayload>(assets, origin, "/data/feed.json", log).then(
        (payload) => payload?.items ?? [],
      );
      return feedPromise;
    },
    getBenchmarks() {
      benchmarksPromise ??= loadAssetJson<StaticBenchmarksPayload>(
        assets,
        origin,
        "/data/benchmarks.json",
        log,
      ).then((payload) => payload?.benchmarks ?? []);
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
): Promise<Response | null> {
  const assetResponse = await assets.fetch(new Request(new URL(assetPath, origin), { method: "GET" }));
  if (!assetResponse.ok) return null;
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
      );
      if (mdResponse) return mdResponse;
    }
    return serveAssetWithDiscoveryHeaders(env.ASSETS, request, target !== null);
  }

  return env.ASSETS.fetch(request);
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

  try {
    const response = await routeWorkerRequest(request, env, url, log);
    const tagged = withRequestId(response, requestId);
    const elapsedMs = Date.now() - startedAt;
    if (tagged.status >= 500) {
      log.error("worker_http_5xx", {
        method: request.method,
        path: url.pathname,
        status: tagged.status,
        elapsed_ms: elapsedMs,
      });
    } else if (elapsedMs >= slowThresholdMs) {
      log.warn("worker_slow_request", {
        method: request.method,
        path: url.pathname,
        status: tagged.status,
        elapsed_ms: elapsedMs,
      });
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
      return new Response(
        JSON.stringify({
          error: "Service Unavailable",
          code: "asset_unavailable",
          requestId,
        }),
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
      );
    }
    throw error;
  }
}

const worker = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const requestId = resolveRequestId(request.headers);
    const startedAt = Date.now();
    try {
      return await handleWorkerFetch(request, env, { requestId });
    } catch (error) {
      let pathname = request.url;
      try {
        pathname = new URL(request.url).pathname;
      } catch {
        // Keep raw URL string when request.url is malformed.
      }
      logger.error("worker_unhandled_error", {
        request_id: requestId,
        method: request.method,
        path: pathname,
        elapsed_ms: Date.now() - startedAt,
        error: serializeError(error),
      });
      return new Response(
        JSON.stringify({ error: "Internal Server Error", requestId }),
        {
          status: 500,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "X-Request-Id",
            "X-Request-Id": requestId,
          },
        },
      );
    }
  },
};

export default worker;
