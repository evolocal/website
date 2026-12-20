import type { Locale } from "@/lib/i18n/config";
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

async function loadAssetJson<T>(assets: AssetsFetcher, origin: string, assetPath: string): Promise<T | null> {
  const response = await assets.fetch(new Request(new URL(assetPath, origin), { method: "GET" }));
  if (!response.ok) return null;
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function createAssetsDataProvider(assets: AssetsFetcher, origin: string): AgentDataProvider {
  let toolsPromise: Promise<StaticToolRecord[]> | null = null;
  let toolDetailsPromise: Promise<AgentToolDetailRecord[]> | null = null;
  let feedPromise: Promise<StaticFeedRecord[]> | null = null;
  let benchmarksPromise: Promise<AgentBenchmarkRecord[]> | null = null;
  const blogPromises: Partial<Record<Locale, Promise<StaticBlogRecord[]>>> = {};

  return {
    getTools() {
      toolsPromise ??= loadAssetJson<StaticToolsPayload>(assets, origin, "/data/tools.json").then(
        (payload) => payload?.tools ?? [],
      );
      return toolsPromise;
    },
    getToolDetails() {
      toolDetailsPromise ??= loadAssetJson<StaticToolsFullPayload>(assets, origin, "/data/tools-full.json").then(
        (payload) => payload?.tools ?? [],
      );
      return toolDetailsPromise;
    },
    async getToolDetail(slug: string) {
      const details = await this.getToolDetails();
      return details.find((tool) => tool.slug === slug) ?? null;
    },
    getBlogPosts(locale: Locale) {
      const path = locale === "zh" ? "/data/blog.zh.json" : "/data/blog.json";
      blogPromises[locale] ??= loadAssetJson<StaticBlogPayload>(assets, origin, path).then(
        (payload) => payload?.posts ?? [],
      );
      return blogPromises[locale]!;
    },
    getFeed() {
      feedPromise ??= loadAssetJson<StaticFeedPayload>(assets, origin, "/data/feed.json").then(
        (payload) => payload?.items ?? [],
      );
      return feedPromise;
    },
    getBenchmarks() {
      benchmarksPromise ??= loadAssetJson<StaticBenchmarksPayload>(assets, origin, "/data/benchmarks.json").then(
        (payload) => payload?.benchmarks ?? [],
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

export async function handleWorkerFetch(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const origin = env.SITE_URL ? env.SITE_URL.replace(/\/+$/, "") : url.origin;
  const pathname = url.pathname;

  if (pathname === "/.well-known/search") {
    const provider = createAssetsDataProvider(env.ASSETS, url.origin);
    return handleAgentSearchRequest(request, provider, origin);
  }

  if (pathname === "/mcp") {
    const provider = createAssetsDataProvider(env.ASSETS, url.origin);
    return handleMcpRequest(request, provider, origin);
  }

  if (pathname === "/mcp/server-card" && (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS")) {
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
      const mdResponse = await tryServeMarkdownMirror(env.ASSETS, url.origin, target.assetPath, request.method);
      if (mdResponse) return mdResponse;
    }
    return serveAssetWithDiscoveryHeaders(env.ASSETS, request, target !== null);
  }

  return env.ASSETS.fetch(request);
}

const worker = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    try {
      return await handleWorkerFetch(request, env);
    } catch (error) {
      console.error(JSON.stringify({ level: "error", event: "worker_unhandled_error", message: error instanceof Error ? error.message : String(error) }));
      return new Response(JSON.stringify({ error: "Internal Server Error" }), {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
  },
};

export default worker;
