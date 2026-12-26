import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readBuildOutput } from "@cloudflare/build-output-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerWebMcpTools } from "@/components/site/webmcp-registrar";
import { CONTENT_SIGNAL_DIRECTIVE, DISCOVERY_LINK_HEADER } from "@/modules/agent-ready/constants";
import { renderAllPageMarkdownMirrors } from "@/modules/agent-ready/markdown";
import { handleMcpRequest, MCP_TOOLS as MCP_REEXPORTED_TOOLS } from "@/modules/agent-ready/mcp";
import { MCP_TOOLS } from "@/modules/agent-ready/mcp-tools";
import { handleAgentSearchRequest } from "@/modules/agent-ready/search";
import type { AgentBenchmarkRecord, AgentDataProvider, AgentSiteSnapshot } from "@/modules/agent-ready/types";
import worker, { handleWorkerFetch, type AssetsFetcher } from "../../worker/index";
import { buildCloudflareOutput, resolveIsPreviewBuild } from "../../scripts/build-cf-worker";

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

  describe("worker traceability, asset diagnostics, and sourcemaps", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("propagates cf-ray or x-request-id as X-Request-Id header on responses", async () => {
      const assets = createMockAssets();
      const cfRayRes = await handleWorkerFetch(
        new Request(`${ORIGIN}/`, { headers: { "cf-ray": "9abc-SJC", "x-request-id": "ignored" } }),
        { ASSETS: assets },
      );
      expect(cfRayRes.headers.get("X-Request-Id")).toBe("9abc-SJC");

      const xReqRes = await handleWorkerFetch(
        new Request(`${ORIGIN}/mcp/server-card`, { headers: { "x-request-id": "trace-worker-1" } }),
        { ASSETS: assets },
      );
      expect(xReqRes.headers.get("X-Request-Id")).toBe("trace-worker-1");
    });

    it("returns 503 with X-Request-Id and structured logs when /data/*.json returns 5xx or corrupt JSON", async () => {
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const broken502Assets: AssetsFetcher = {
        async fetch() {
          return new Response("upstream failure", { status: 502 });
        },
      };
      const res502 = await handleWorkerFetch(
        new Request(`${ORIGIN}/.well-known/search?q=ollama`, { headers: { "x-request-id": "req-502" } }),
        { ASSETS: broken502Assets },
      );
      expect(res502.status).toBe(503);
      expect(res502.headers.get("X-Request-Id")).toBe("req-502");
      expect(await res502.json()).toEqual({
        error: "Service Unavailable",
        code: "asset_unavailable",
        requestId: "req-502",
      });

      const corruptJsonAssets: AssetsFetcher = {
        async fetch() {
          return new Response("{corrupt-json", { status: 200, headers: { "Content-Type": "application/json" } });
        },
      };
      const resCorrupt = await handleWorkerFetch(
        new Request(`${ORIGIN}/.well-known/search?q=ollama`, { headers: { "cf-ray": "ray-corrupt" } }),
        { ASSETS: corruptJsonAssets },
      );
      expect(resCorrupt.status).toBe(503);
      expect(resCorrupt.headers.get("X-Request-Id")).toBe("ray-corrupt");

      const events = errSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(events.some((e) => e.event === "worker_asset_load_failed" && e.status === 502 && e.request_id === "req-502")).toBe(true);
      expect(events.some((e) => e.event === "worker_asset_load_failed" && e.reason === "invalid_json" && e.request_id === "ray-corrupt")).toBe(true);
    });

    it("logs worker_unhandled_error and returns 500 with requestId and X-Request-Id", async () => {
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const throwingAssets: AssetsFetcher = {
        async fetch() {
          throw new Error("boom token=sk-12345678");
        },
      };

      const res = await worker.fetch(
        new Request(`${ORIGIN}/`, { headers: { "cf-ray": "ray-crash-1" } }),
        { ASSETS: throwingAssets },
      );
      expect(res.status).toBe(500);
      expect(res.headers.get("X-Request-Id")).toBe("ray-crash-1");
      expect(await res.json()).toEqual({
        error: "Internal Server Error",
        requestId: "ray-crash-1",
      });

      expect(errSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(String(errSpy.mock.calls[0]![0]));
      expect(parsed).toMatchObject({
        level: "error",
        component: "worker:edge",
        event: "worker_unhandled_error",
        request_id: "ray-crash-1",
        method: "GET",
        path: "/",
      });
      expect(parsed.error.message).toBe("boom token=[REDACTED]");
    });

    it("logs worker_slow_request when elapsed_ms exceeds threshold", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const assets = createMockAssets();
      const res = await handleWorkerFetch(
        new Request(`${ORIGIN}/mcp/server-card`, { headers: { "x-request-id": "req-slow" } }),
        { ASSETS: assets },
        { slowThresholdMs: 0 },
      );
      expect(res.status).toBe(200);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
        level: "warn",
        event: "worker_slow_request",
        request_id: "req-slow",
        path: "/mcp/server-card",
      });
    });

    it("emits linked index.js.map sourcemap recognized by Cloudflare Build Output v1", async () => {
      const tmpRoot = mkdtempSync(path.join(tmpdir(), "evolocal-worker-output-"));
      const tmpAssets = path.join(tmpRoot, "out");
      try {
        mkdirSync(tmpAssets, { recursive: true });
        writeFileSync(path.join(tmpAssets, "index.html"), "<!doctype html><html></html>", "utf8");
        await buildCloudflareOutput({
          root: process.cwd(),
          outputRoot: tmpRoot,
          assetsDir: tmpAssets,
          isPreview: false,
        });
        const output = await readBuildOutput(tmpRoot);
        const bundleDir = output.workers.default.bundleDir!;
        expect(statSync(path.join(bundleDir, "index.js")).size).toBeGreaterThan(0);
        expect(statSync(path.join(bundleDir, "index.js.map")).size).toBeGreaterThan(0);
        expect(output.workers.default.config.manifest?.modules).toMatchObject({
          "index.js": { type: "esm" },
          "index.js.map": { type: "sourcemap" },
        });
      } finally {
        rmSync(tmpRoot, { recursive: true, force: true });
      }
    });

    it("logs structured mcp_tool_failed and mcp_jsonrpc_invalid_request while preserving JSON-RPC payloads", async () => {
      expect(MCP_REEXPORTED_TOOLS).toBe(MCP_TOOLS);

      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const failingProvider: AgentDataProvider = {
        async getTools() {
          throw new Error("db timeout api_key=sk-live-secret999");
        },
        async getToolDetails() {
          return [];
        },
        async getToolDetail() {
          return null;
        },
        async getBlogPosts() {
          return [];
        },
        async getFeed() {
          return [];
        },
        async getBenchmarks() {
          return [];
        },
      };

      const toolFailRes = await handleMcpRequest(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 9,
            method: "tools/call",
            params: { name: "list_local_ai_tools", arguments: {} },
          }),
        }),
        failingProvider,
        ORIGIN,
      );
      expect(toolFailRes.status).toBe(500);
      expect(await toolFailRes.json()).toEqual({
        jsonrpc: "2.0",
        id: 9,
        error: { code: -32603, message: "Internal error" },
      });
      expect(errSpy).toHaveBeenCalledTimes(1);
      const toolErrLog = JSON.parse(String(errSpy.mock.calls[0]![0])) as Record<string, unknown>;
      expect(toolErrLog).toMatchObject({
        level: "error",
        component: "agent-ready:mcp",
        event: "mcp_tool_failed",
        method: "tools/call",
        tool: "list_local_ai_tools",
      });
      expect(typeof toolErrLog.elapsed_ms).toBe("number");
      expect(JSON.stringify(toolErrLog)).not.toContain("sk-live-secret999");

      const parseErrRes = await handleMcpRequest(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{bad-json",
        }),
        failingProvider,
        ORIGIN,
      );
      expect(parseErrRes.status).toBe(400);
      expect(await parseErrRes.json()).toEqual({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON payload" },
      });

      const invalidReqRes = await handleMcpRequest(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "1.0", method: "ping" }),
        }),
        failingProvider,
        ORIGIN,
      );
      expect(invalidReqRes.status).toBe(400);
      expect(await invalidReqRes.json()).toEqual({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
      });

      const badParamsRes = await handleMcpRequest(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 10, method: "tools/call", params: {} }),
        }),
        failingProvider,
        ORIGIN,
      );
      expect(badParamsRes.status).toBe(200);
      expect(await badParamsRes.json()).toEqual({
        jsonrpc: "2.0",
        id: 10,
        error: { code: -32602, message: "Invalid params: tool name is required" },
      });

      const warnLogs = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(warnLogs.map((entry) => entry.reason)).toEqual([
        "invalid_json",
        "invalid_jsonrpc",
        "invalid_tool_params",
      ]);
      for (const entry of warnLogs) {
        expect(entry.component).toBe("agent-ready:mcp");
        expect(entry.event).toBe("mcp_jsonrpc_invalid_request");
        expect(typeof entry.elapsed_ms).toBe("number");
      }
    });

    it("rejects unknown or misspelled MCP tool arguments instead of silently stripping them", async () => {
      for (const tool of MCP_TOOLS) {
        expect(tool.inputSchema.additionalProperties).toBe(false);
      }

      const assets = createMockAssets();
      const invalidCalls: Array<{ name: string; arguments: Record<string, unknown>; badKey: string }> = [
        { name: "list_benchmarks", arguments: { q: "NONEXISTENT_MODEL_XYZ" }, badKey: "q" },
        { name: "list_local_ai_tools", arguments: { query: "NONEXISTENT_TOOL_XYZ" }, badKey: "query" },
        { name: "search_evolocal", arguments: { query: "ollama", q: "extra" }, badKey: "q" },
        { name: "get_tool_detail", arguments: { slug: "ollama", id: "1" }, badKey: "id" },
        { name: "list_latest_feed", arguments: { q: "ollama" }, badKey: "q" },
      ];

      for (const testCase of invalidCalls) {
        const res = await handleWorkerFetch(
          new Request(`${ORIGIN}/mcp`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: testCase.name,
              method: "tools/call",
              params: { name: testCase.name, arguments: testCase.arguments },
            }),
          }),
          { ASSETS: assets },
        );
        expect(res.status, testCase.name).toBe(200);
        const payload = (await res.json()) as {
          result: {
            isError?: boolean;
            structuredContent: {
              error: string;
              issues: Array<{ code: string; keys?: string[] }>;
            };
          };
        };
        expect(payload.result.isError, testCase.name).toBe(true);
        expect(payload.result.structuredContent.error).toBe("Invalid arguments");
        expect(
          payload.result.structuredContent.issues.some(
            (issue) => issue.code === "unrecognized_keys" && issue.keys?.includes(testCase.badKey),
          ),
          testCase.name,
        ).toBe(true);
      }

      const validBenchRes = await handleWorkerFetch(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: "bench-valid",
            method: "tools/call",
            params: { name: "list_benchmarks", arguments: { query: "NONEXISTENT_MODEL_XYZ" } },
          }),
        }),
        { ASSETS: assets },
      );
      const validBenchJson = (await validBenchRes.json()) as {
        result: { isError?: boolean; structuredContent: { total: number; items: unknown[] } };
      };
      expect(validBenchJson.result.isError).toBeUndefined();
      expect(validBenchJson.result.structuredContent.total).toBe(0);
      expect(validBenchJson.result.structuredContent.items).toEqual([]);
    });

    it("honors limit=20 across tools, articles, feed, and benchmarks in /.well-known/search and search_evolocal", async () => {
      const largeProvider: AgentDataProvider = {
        async getTools() {
          return Array.from({ length: 15 }, (_, i) => ({
            slug: `local-tool-${i}`,
            name: `Local Tool ${i}`,
            tagline: "Local AI inference runtime",
            category: "inference" as const,
            platforms: ["macos" as const],
            license: "MIT",
            isOpenSource: true,
            pricing: "open" as const,
            hardware: "cpu" as const,
            stars: 1000 - i,
            featured: false,
            verifiedAt: "2026-12-01T00:00:00Z",
            searchTitle: `local tool ${i}`,
            searchBody: "local ai inference runtime",
          }));
        },
        async getToolDetails() {
          return [];
        },
        async getToolDetail() {
          return null;
        },
        async getBlogPosts() {
          return Array.from({ length: 12 }, (_, i) => ({
            slug: `local-post-${i}`,
            issueNumber: i + 1,
            title: `Local AI Guide ${i}`,
            description: "Local AI guide",
            summary: "Local AI guide",
            author: "test",
            tags: ["local"],
            publishedAt: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
            updatedAt: "2026-12-20T00:00:00Z",
            readingMinutes: 5,
            searchTitle: `local ai guide ${i}`,
            searchBody: "local ai guide",
          }));
        },
        async getFeed() {
          return Array.from({ length: 14 }, (_, i) => ({
            id: i + 1,
            sourceId: 10,
            url: `https://example.com/local-${i}`,
            title: `Local Release ${i}`,
            titleZh: null,
            excerpt: "Local AI release update",
            summaryZh: null,
            author: null,
            publishedAt: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
            itemType: "release" as const,
            score: 10,
            isFeatured: false,
            sourceName: "Local",
            sourceTrust: "official" as const,
            searchTitle: `local release ${i}`,
            searchBody: "local ai release update",
          }));
        },
        async getBenchmarks(): Promise<AgentBenchmarkRecord[]> {
          return Array.from({ length: 11 }, (_, i) => ({
            ...SNAPSHOT.benchmarks[0]!,
            id: `local-bench-${i}`,
            artifactId: `local-model-${i}`,
            modelTitle: `Local Model ${i}`,
          }));
        },
      };

      const searchRes = await handleAgentSearchRequest(
        new Request(`${ORIGIN}/.well-known/search?q=local&limit=20`),
        largeProvider,
        ORIGIN,
      );
      expect(searchRes.status).toBe(200);
      const md = await searchRes.text();
      expect(md).toContain("Matches: 15 tools, 11 benchmarks, 12 articles, 14 feed updates");

      const mcpRes = await handleMcpRequest(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 20,
            method: "tools/call",
            params: { name: "search_evolocal", arguments: { query: "local", limit: 20 } },
          }),
        }),
        largeProvider,
        ORIGIN,
      );
      expect(mcpRes.status).toBe(200);
      const mcpJson = (await mcpRes.json()) as {
        result: {
          structuredContent: {
            tools: unknown[];
            benchmarks: unknown[];
            posts: unknown[];
            feed: unknown[];
          };
        };
      };
      expect(mcpJson.result.structuredContent.tools).toHaveLength(15);
      expect(mcpJson.result.structuredContent.benchmarks).toHaveLength(11);
      expect(mcpJson.result.structuredContent.posts).toHaveLength(12);
      expect(mcpJson.result.structuredContent.feed).toHaveLength(14);
    });

    it("propagates 503 no-store on markdown mirror 5xx and refuses to re-label HTML SPA fallback as text/markdown", async () => {
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const assets503: AssetsFetcher = {
        async fetch(input) {
          const u = new URL(input instanceof Request ? input.url : String(input));
          if (u.pathname === "/md/benchmarks.md") return new Response("storage down", { status: 503 });
          if (u.pathname === "/benchmarks") {
            return new Response("<html><body>HTML page</body></html>", {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      };

      const res503 = await handleWorkerFetch(
        new Request(`${ORIGIN}/benchmarks`, {
          headers: { Accept: "text/markdown", "x-request-id": "md-503" },
        }),
        { ASSETS: assets503 },
      );
      expect(res503.status).toBe(503);
      expect(res503.headers.get("Cache-Control")).toBe("no-store");
      expect(res503.headers.get("X-Request-Id")).toBe("md-503");

      const assetsSpa: AssetsFetcher = {
        async fetch(input) {
          const u = new URL(input instanceof Request ? input.url : String(input));
          if (u.pathname === "/md/tools/ghost.md" || u.pathname === "/md/benchmarks.md") {
            return new Response("<!doctype html><html><body>Fallback</body></html>", {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            });
          }
          if (u.pathname === "/benchmarks") {
            return new Response("<html><body>Real Benchmarks HTML</body></html>", {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      };

      const ghostMdRes = await handleWorkerFetch(new Request(`${ORIGIN}/tools/ghost.md`), {
        ASSETS: assetsSpa,
      });
      expect(ghostMdRes.status).toBe(404);
      expect(ghostMdRes.headers.get("Cache-Control")).toBe("no-store");
      expect(ghostMdRes.headers.get("Content-Type")).not.toContain("text/markdown");

      const negotiatedFallbackRes = await handleWorkerFetch(
        new Request(`${ORIGIN}/benchmarks`, { headers: { Accept: "text/markdown" } }),
        { ASSETS: assetsSpa },
      );
      expect(negotiatedFallbackRes.status).toBe(200);
      expect(negotiatedFallbackRes.headers.get("Content-Type")).toContain("text/html");
      expect(negotiatedFallbackRes.headers.get("Vary")).toContain("Accept");

      expect(errSpy).toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalled();
    });

    it("returns 503 no-store instead of cached empty catalog when /data/*.json returns 404 or wrong JSON shape", async () => {
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const assets404: AssetsFetcher = {
        async fetch() {
          return new Response("Not Found", { status: 404 });
        },
      };
      const search404 = await handleWorkerFetch(
        new Request(`${ORIGIN}/.well-known/search?q=ollama`, {
          headers: { "x-request-id": "data-404" },
        }),
        { ASSETS: assets404 },
      );
      expect(search404.status).toBe(503);
      expect(search404.headers.get("Cache-Control")).toBe("no-store");
      expect(search404.headers.get("X-Request-Id")).toBe("data-404");

      const assetsWrongShape: AssetsFetcher = {
        async fetch() {
          return new Response(JSON.stringify({ error: "deploy_incomplete" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      };
      const mcpWrongShape = await handleWorkerFetch(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-request-id": "data-shape" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 9,
            method: "tools/call",
            params: { name: "list_local_ai_tools", arguments: {} },
          }),
        }),
        { ASSETS: assetsWrongShape },
      );
      expect(mcpWrongShape.status).toBe(503);
      expect(mcpWrongShape.headers.get("Cache-Control")).toBe("no-store");
      expect(mcpWrongShape.headers.get("X-Request-Id")).toBe("data-shape");

      const searchWrongShape = await handleWorkerFetch(
        new Request(`${ORIGIN}/.well-known/search?q=ollama`, {
          headers: { "x-request-id": "search-shape" },
        }),
        { ASSETS: assetsWrongShape },
      );
      expect(searchWrongShape.status).toBe(503);
      expect(searchWrongShape.headers.get("Cache-Control")).toBe("no-store");

      const events = errSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(
        events.some(
          (e) =>
            e.event === "worker_asset_load_failed" &&
            e.reason === "invalid_shape" &&
            e.expected_field === "tools" &&
            e.request_id === "data-shape",
        ),
      ).toBe(true);
    });
  });
});
