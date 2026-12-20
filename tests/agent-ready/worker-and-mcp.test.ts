import { describe, expect, it, vi } from "vitest";

import { registerWebMcpTools } from "@/components/site/webmcp-registrar";
import { CONTENT_SIGNAL_DIRECTIVE, DISCOVERY_LINK_HEADER } from "@/modules/agent-ready/constants";
import { renderAllPageMarkdownMirrors } from "@/modules/agent-ready/markdown";
import type { AgentSiteSnapshot } from "@/modules/agent-ready/types";
import { handleWorkerFetch, type AssetsFetcher } from "../../worker/index";
import { resolveIsPreviewBuild } from "../../scripts/build-cf-worker";

const ORIGIN = "https://evolocal.ai";

const SNAPSHOT: AgentSiteSnapshot = {
  generatedAt: "2026-12-20T00:00:00.000Z",
  tools: [
    {
      slug: "ollama",
      name: "Ollama",
      tagline: "Run open LLMs locally with one command",
      category: "inference",
      platforms: ["macos", "linux", "windows", "docker"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      stars: 120000,
      featured: true,
      verifiedAt: "2026-12-01T00:00:00.000Z",
      searchTitle: "ollama",
      searchBody: "local llm runtime gguf",
    },
  ],
  toolDetails: [
    {
      slug: "ollama",
      name: "Ollama",
      tagline: "Run open LLMs locally with one command",
      summary: "Cross-platform local model runtime powered by llama.cpp.",
      bestFor: "Developers wanting a simple CLI and OpenAI-compatible local server.",
      highlights: ["One-command model pull", "OpenAI-compatible REST API"],
      category: "inference",
      platforms: ["macos", "linux", "windows", "docker"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      hardwareNote: "Runs 7B Q4 on 8GB RAM",
      websiteUrl: "https://ollama.com",
      repoUrl: "https://github.com/ollama/ollama",
      docsUrl: "https://github.com/ollama/ollama/tree/main/docs",
      stars: 120000,
      featured: true,
      verifiedAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:00.000Z",
    },
  ],
  blogEn: [
    {
      slug: "local-ai-hardware-math",
      issueNumber: 1,
      title: "Local LLM Hardware Math",
      description: "VRAM and bandwidth formulas.",
      summary: "How memory bandwidth bounds local LLM speed.",
      author: "guoxudong",
      tags: ["VRAM"],
      publishedAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      readingMinutes: 8,
      searchTitle: "local llm hardware math",
      searchBody: "vram memory bandwidth",
      body: "Body text.",
    },
  ],
  blogZh: [],
  feed: [
    {
      id: 1,
      sourceId: 10,
      url: "https://github.com/ollama/ollama/releases/tag/v0.40.20",
      title: "Ollama v0.40.20",
      titleZh: "Ollama 发布 v0.40.20",
      excerpt: "Improved GGUF quantization speed.",
      summaryZh: "改进 GGUF 量化速度。",
      author: null,
      publishedAt: "2026-12-15T00:00:00.000Z",
      itemType: "release",
      score: 9,
      isFeatured: true,
      sourceName: "Ollama",
      sourceTrust: "official",
      searchTitle: "ollama v0.40.20",
      searchBody: "gguf quantization",
    },
  ],
  benchmarks: [
    {
      id: "qwen3-8b|0",
      artifactId: "qwen3-8b-q4",
      modelTitle: "Qwen3 8B",
      quantization: "Q4_K_M",
      modelPublisher: "Qwen",
      hardwareLabel: "Apple M4 Max",
      engine: "llama.cpp",
      backend: "metal",
      suite: "zh-core",
      reasoningMode: "off",
      speedMetric: "decode_tps",
      speedTps: 68.4,
      passRate: 0.92,
      passed: 46,
      total: 50,
      peakMemBytes: 6 * 1024 ** 3,
      peakGpuMemBytes: 5.5 * 1024 ** 3,
      latencyP50Ms: 140,
      contextSize: 8192,
      measuredAt: "2026-12-12T00:00:00.000Z",
    },
  ],
};

function createMockAssets(): AssetsFetcher {
  const files = new Map<string, { body: string; contentType: string }>();
  files.set("/", { body: "<!DOCTYPE html><html><body>EvoLocal Lab</body></html>", contentType: "text/html; charset=utf-8" });
  files.set("/data/tools.json", { body: JSON.stringify({ tools: SNAPSHOT.tools }), contentType: "application/json" });
  files.set("/data/tools-full.json", { body: JSON.stringify({ tools: SNAPSHOT.toolDetails }), contentType: "application/json" });
  files.set("/data/blog.json", { body: JSON.stringify({ posts: SNAPSHOT.blogEn }), contentType: "application/json" });
  files.set("/data/blog.zh.json", { body: JSON.stringify({ posts: SNAPSHOT.blogZh }), contentType: "application/json" });
  files.set("/data/feed.json", { body: JSON.stringify({ items: SNAPSHOT.feed }), contentType: "application/json" });
  files.set("/data/benchmarks.json", {
    body: JSON.stringify({ benchmarks: SNAPSHOT.benchmarks, sha256: null, generatedAt: SNAPSHOT.generatedAt }),
    contentType: "application/json",
  });

  for (const mirror of renderAllPageMarkdownMirrors(SNAPSHOT, ORIGIN)) {
    files.set(`/${mirror.relativePath}`, { body: mirror.content, contentType: "text/markdown; charset=utf-8" });
  }

  return {
    async fetch(input: RequestInfo | URL): Promise<Response> {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      const entry = files.get(url.pathname);
      if (!entry) return new Response("Not Found", { status: 404 });
      return new Response(entry.body, { status: 200, headers: { "Content-Type": entry.contentType } });
    },
  };
}

describe("Cloudflare Edge Worker AgentReady endpoints", () => {
  it("negotiates text/markdown vs text/html with Vary: Accept and Link headers", async () => {
    const assets = createMockAssets();

    const htmlRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/`, { headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" } }),
      { ASSETS: assets },
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("Content-Type")).toContain("text/html");
    expect(htmlRes.headers.get("Vary")).toContain("Accept");
    expect(htmlRes.headers.get("Link")).toBe(DISCOVERY_LINK_HEADER);

    const mdRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/`, { headers: { Accept: "text/markdown" } }),
      { ASSETS: assets },
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(mdRes.headers.get("Vary")).toBe("Accept");
    expect(mdRes.headers.get("Content-Signal")).toBe(CONTENT_SIGNAL_DIRECTIVE);
    expect(Number(mdRes.headers.get("x-markdown-tokens"))).toBeGreaterThan(10);
    const mdBody = await mdRes.text();
    expect(mdBody).toContain("# EvoLocal Lab");
    expect(mdBody).toContain("endpoint:");
  });

  it("serves Search for Agents at /.well-known/search in Markdown", async () => {
    const assets = createMockAssets();

    const okRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/.well-known/search?q=ollama`, { headers: { Accept: "text/markdown" } }),
      { ASSETS: assets },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(okRes.headers.get("Accept-Query")).toBe("q");
    const body = await okRes.text();
    expect(body.startsWith('# Search results for "ollama"')).toBe(true);
    expect(body).toContain("Ollama");

    const badRes = await handleWorkerFetch(new Request(`${ORIGIN}/.well-known/search`), { ASSETS: assets });
    expect(badRes.status).toBe(400);
    expect(badRes.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
  });

  it("serves SEP-2127 MCP server card and Streamable HTTP JSON-RPC tools at /mcp", async () => {
    const assets = createMockAssets();

    const cardRes = await handleWorkerFetch(new Request(`${ORIGIN}/mcp/server-card`), { ASSETS: assets });
    expect(cardRes.status).toBe(200);
    expect(cardRes.headers.get("Content-Type")).toBe("application/mcp-server-card+json; charset=utf-8");
    expect(cardRes.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const initRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
      }),
      { ASSETS: assets },
    );
    const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe("ai.evolocal/hub");

    const listRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      }),
      { ASSETS: assets },
    );
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((tool) => tool.name)).toEqual([
      "search_evolocal",
      "list_local_ai_tools",
      "get_tool_detail",
      "list_benchmarks",
      "list_latest_feed",
    ]);

    const detailRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "get_tool_detail", arguments: { slug: "ollama" } },
        }),
      }),
      { ASSETS: assets },
    );
    const detailJson = (await detailRes.json()) as {
      result: { structuredContent: { slug: string; websiteUrl: string } };
    };
    expect(detailJson.result.structuredContent.slug).toBe("ollama");
    expect(detailJson.result.structuredContent.websiteUrl).toBe("https://ollama.com");

    const benchRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "list_benchmarks", arguments: { hardware: "M4" } },
        }),
      }),
      { ASSETS: assets },
    );
    const benchJson = (await benchRes.json()) as {
      result: { structuredContent: { total: number; items: Array<{ modelTitle: string }> } };
    };
    expect(benchJson.result.structuredContent.total).toBe(1);
    expect(benchJson.result.structuredContent.items[0]?.modelTitle).toBe("Qwen3 8B");

    const feedRes = await handleWorkerFetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: "list_latest_feed", arguments: { type: "release", locale: "zh" } },
        }),
      }),
      { ASSETS: assets },
    );
    expect(feedRes.status).toBe(200);
    const feedJson = (await feedRes.json()) as {
      result: { structuredContent: { total: number; items: Array<{ title: string; publishedAt: string | null }> } };
    };
    expect(feedJson.result.structuredContent.total).toBe(1);
    expect(feedJson.result.structuredContent.items[0]?.title).toBe("Ollama 发布 v0.40.20");
    expect(feedJson.result.structuredContent.items[0]?.publishedAt).toBe("2026-12-15T00:00:00.000Z");

    const getMethodRes = await handleWorkerFetch(new Request(`${ORIGIN}/mcp`), { ASSETS: assets });
    expect(getMethodRes.status).toBe(405);
    expect(getMethodRes.headers.get("Allow")).toBe("POST, OPTIONS");
  });

  it("registers WebMCP tools via window.toolManager and falls back to document.modelContext", () => {
    const registerSpec = vi.fn();
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;

    try {
      const controller = new AbortController();
      Object.defineProperty(globalThis, "window", {
        value: { toolManager: { registerTool: registerSpec } },
        configurable: true,
      });
      const specCount = registerWebMcpTools(controller.signal);
      expect(specCount).toBe(5);
      expect(registerSpec).toHaveBeenCalledTimes(5);

      const registerLegacy = vi.fn();
      Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
      Object.defineProperty(globalThis, "document", {
        value: { modelContext: { registerTool: registerLegacy } },
        configurable: true,
      });
      const legacyCount = registerWebMcpTools(controller.signal);
      expect(legacyCount).toBe(5);
      expect(registerLegacy).toHaveBeenCalledTimes(5);
    } finally {
      Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true });
      Object.defineProperty(globalThis, "document", { value: prevDocument, configurable: true });
    }
  });

  it("detects Workers Builds preview vs production build context accurately", () => {
    expect(resolveIsPreviewBuild(undefined, {})).toBe(false);
    expect(resolveIsPreviewBuild(undefined, { CLOUDFLARE_PREVIEW_BUILD: "true" })).toBe(true);
    expect(resolveIsPreviewBuild(undefined, { WORKERS_CI: "1", WORKERS_CI_BRANCH: "feat/agent-ready" })).toBe(true);
    expect(resolveIsPreviewBuild(undefined, { WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" })).toBe(false);
    expect(resolveIsPreviewBuild(false, { WORKERS_CI: "1", WORKERS_CI_BRANCH: "feat/agent-ready" })).toBe(false);
  });
});
