"use client";

import { useEffect } from "react";

import type { Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import type {
  AgentBenchmarkRecord,
  AgentToolDetailRecord,
  StaticBenchmarksPayload,
  StaticToolsFullPayload,
} from "@/modules/agent-ready/types";
import {
  HARDWARE_TIERS,
  PLATFORMS,
  PRICING_MODELS,
  TOOL_CATEGORY_IDS,
} from "@/modules/content/contracts";
import { localizeToolDetail, localizeToolListItem } from "@/modules/i18n/catalog";
import { loadStaticBlog, loadStaticFeed, loadStaticTools } from "@/modules/static/client-loader";
import { queryStaticTools, searchStaticSite } from "@/modules/static/client-query";
import type { WebMcpAnnotations } from "@/types/webmcp";

interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: WebMcpAnnotations;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

let fullToolsPromise: Promise<StaticToolsFullPayload | null> | null = null;
let benchmarksPromise: Promise<StaticBenchmarksPayload | null> | null = null;

function parseLocale(raw: unknown): Locale {
  return raw === "zh" ? "zh" : "en";
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asLimit(value: unknown, fallback: number, max: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1
    ? Math.min(value, max)
    : fallback;
}

async function fetchJsonOptional<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function callMcpToolFallback(name: string, args: Record<string, unknown>): Promise<unknown> {
  const res = await fetch("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  if (!res.ok) {
    return { error: `MCP request failed (${res.status})` };
  }
  const payload = (await res.json()) as { result?: { structuredContent?: unknown }; error?: unknown };
  return payload.result?.structuredContent ?? payload;
}

function loadFullTools(): Promise<StaticToolsFullPayload | null> {
  fullToolsPromise ??= fetchJsonOptional<StaticToolsFullPayload>("/data/tools-full.json").then((data) => {
    if (!data) fullToolsPromise = null;
    return data;
  });
  return fullToolsPromise;
}

function loadBenchmarksSnapshot(): Promise<StaticBenchmarksPayload | null> {
  benchmarksPromise ??= fetchJsonOptional<StaticBenchmarksPayload>("/data/benchmarks.json").then((data) => {
    if (!data) benchmarksPromise = null;
    return data;
  });
  return benchmarksPromise;
}

function buildWebMcpTools(): ToolDefinition[] {
  const readOnly: WebMcpAnnotations = { readOnlyHint: true, openWorldHint: false, idempotentHint: true };

  return [
    {
      name: "search_evolocal",
      title: "Search EvoLocal Lab",
      description:
        "Search verified local AI tools, technical blog articles, and curated open-source updates across EvoLocal Lab.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords or natural-language search query." },
          locale: { type: "string", enum: ["en", "zh"], default: "en" },
          limit: { type: "integer", minimum: 1, maximum: 20, default: 8 },
        },
        required: ["query"],
      },
      outputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          tools: { type: "array" },
          posts: { type: "array" },
          feed: { type: "array" },
        },
      },
      annotations: readOnly,
      execute: async (args) => {
        const query = asOptionalString(args.query) ?? "";
        const locale = parseLocale(args.locale);
        const limit = asLimit(args.limit, 8, 20);
        if (!query) return { error: "query is required" };
        try {
          const [toolsPayload, blogPayload, feedPayload] = await Promise.all([
            loadStaticTools(),
            loadStaticBlog(locale),
            loadStaticFeed(),
          ]);
          const hits = searchStaticSite(
            { tools: toolsPayload.tools, posts: blogPayload.posts, feed: feedPayload.items },
            { q: query, page: 1 },
            limit,
          );
          return {
            query,
            locale,
            tools: hits.tools.slice(0, limit).map((tool) => {
              const localized = localizeToolListItem(tool, locale);
              return { ...localized, url: localizePath(`/tools/${localized.slug}`, locale) };
            }),
            posts: hits.posts.slice(0, limit).map((post) => ({
              slug: post.slug,
              title: post.title,
              summary: post.summary,
              url: localizePath(`/blog/${post.slug}`, locale),
            })),
            feed: hits.items.slice(0, limit),
          };
        } catch {
          return callMcpToolFallback("search_evolocal", { query, locale, limit });
        }
      },
    },
    {
      name: "filter_local_ai_tools",
      title: "Filter Local AI Tools",
      description:
        "Filter EvoLocal Lab's verified local AI tools by category, platform, hardware tier, pricing, open-source status, or keyword.",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string" },
          category: { type: "string", enum: [...TOOL_CATEGORY_IDS] },
          platform: { type: "string", enum: [...PLATFORMS] },
          hardware: { type: "string", enum: [...HARDWARE_TIERS] },
          pricing: { type: "string", enum: [...PRICING_MODELS] },
          open: { type: "boolean" },
          sort: { type: "string", enum: ["recommended", "popular", "newest"], default: "recommended" },
          locale: { type: "string", enum: ["en", "zh"], default: "en" },
          limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
        },
      },
      outputSchema: {
        type: "object",
        properties: { total: { type: "integer" }, items: { type: "array" } },
      },
      annotations: readOnly,
      execute: async (args) => {
        const locale = parseLocale(args.locale);
        const limit = asLimit(args.limit, 15, 50);
        try {
          const payload = await loadStaticTools();
          const category = TOOL_CATEGORY_IDS.find((c) => c === args.category);
          const platform = PLATFORMS.find((p) => p === args.platform);
          const hardware = HARDWARE_TIERS.find((h) => h === args.hardware);
          const pricing = PRICING_MODELS.find((p) => p === args.pricing);
          const sort =
            args.sort === "popular" || args.sort === "newest" ? args.sort : "recommended";
          const result = queryStaticTools(
            payload.tools,
            {
              q: asOptionalString(args.q) ?? "",
              category,
              platform,
              hardware,
              pricing,
              open: typeof args.open === "boolean" ? (args.open ? "true" : "false") : undefined,
              sort,
              page: 1,
            },
            limit,
          );
          return {
            total: result.total,
            items: result.items.map((tool) => {
              const localized = localizeToolListItem(tool, locale);
              return { ...localized, url: localizePath(`/tools/${localized.slug}`, locale) };
            }),
          };
        } catch {
          return callMcpToolFallback("list_local_ai_tools", args);
        }
      },
    },
    {
      name: "get_tool_detail",
      title: "Get Local AI Tool Detail",
      description: "Get verified details, hardware requirements, highlights, and official links for a tool slug.",
      inputSchema: {
        type: "object",
        properties: {
          slug: { type: "string", description: "Tool slug, e.g. ollama or llama-cpp." },
          locale: { type: "string", enum: ["en", "zh"], default: "en" },
        },
        required: ["slug"],
      },
      outputSchema: { type: "object" },
      annotations: readOnly,
      execute: async (args) => {
        const slug = asOptionalString(args.slug) ?? "";
        const locale = parseLocale(args.locale);
        if (!slug) return { error: "slug is required" };
        const full = await loadFullTools();
        if (full) {
          const found: AgentToolDetailRecord | undefined = full.tools.find((t) => t.slug === slug);
          if (!found) return { error: `Tool "${slug}" not found.` };
          const localized = localizeToolDetail(found, locale);
          return { ...localized, url: localizePath(`/tools/${localized.slug}`, locale) };
        }
        return callMcpToolFallback("get_tool_detail", { slug, locale });
      },
    },
    {
      name: "get_benchmark_summary",
      title: "Query InferYard Benchmarks",
      description:
        "Query InferYard official local LLM benchmark results by model keyword, hardware, inference engine, or suite.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          hardware: { type: "string" },
          engine: { type: "string" },
          suite: { type: "string" },
          limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
        },
      },
      outputSchema: {
        type: "object",
        properties: { total: { type: "integer" }, items: { type: "array" } },
      },
      annotations: readOnly,
      execute: async (args) => {
        const limit = asLimit(args.limit, 15, 50);
        const snapshot = await loadBenchmarksSnapshot();
        if (!snapshot) {
          return callMcpToolFallback("list_benchmarks", args);
        }
        let rows: AgentBenchmarkRecord[] = snapshot.benchmarks;
        const query = asOptionalString(args.query)?.toLowerCase();
        const hardware = asOptionalString(args.hardware)?.toLowerCase();
        const engine = asOptionalString(args.engine)?.toLowerCase();
        const suite = asOptionalString(args.suite)?.toLowerCase();
        if (query) {
          rows = rows.filter((r) =>
            `${r.modelTitle} ${r.artifactId} ${r.quantization} ${r.hardwareLabel} ${r.engine}`
              .toLowerCase()
              .includes(query),
          );
        }
        if (hardware) rows = rows.filter((r) => r.hardwareLabel.toLowerCase().includes(hardware));
        if (engine) rows = rows.filter((r) => r.engine.toLowerCase().includes(engine));
        if (suite) rows = rows.filter((r) => r.suite.toLowerCase() === suite);
        return { total: rows.length, items: rows.slice(0, limit) };
      },
    },
    {
      name: "navigate_section",
      title: "Navigate EvoLocal Lab",
      description: "Navigate the current browser tab to a section of EvoLocal Lab in English or Chinese.",
      inputSchema: {
        type: "object",
        properties: {
          section: {
            type: "string",
            enum: ["home", "directory", "benchmarks", "pelican", "blog", "feed", "about", "search"],
          },
          locale: { type: "string", enum: ["en", "zh"], default: "en" },
          query: { type: "string", description: "Optional search query when navigating to search or directory." },
        },
        required: ["section"],
      },
      outputSchema: {
        type: "object",
        properties: { navigatedTo: { type: "string" } },
      },
      annotations: { readOnlyHint: false, openWorldHint: false, idempotentHint: true },
      execute: async (args) => {
        const locale = parseLocale(args.locale);
        const sectionPaths: Record<string, string> = {
          home: "/",
          directory: "/directory",
          benchmarks: "/benchmarks",
          pelican: "/benchmarks/pelican",
          blog: "/blog",
          feed: "/feed",
          about: "/about",
          search: "/search",
        };
        const basePath = sectionPaths[String(args.section)] ?? "/";
        const query = asOptionalString(args.query);
        const targetPath = localizePath(
          query && (basePath === "/search" || basePath === "/directory")
            ? `${basePath}?q=${encodeURIComponent(query)}`
            : basePath,
          locale,
        );
        window.location.assign(targetPath);
        return { navigatedTo: targetPath };
      },
    },
  ];
}

export function registerWebMcpTools(signal: AbortSignal): number {
  if (typeof window === "undefined") return 0;
  const tools = buildWebMcpTools();

  if (window.toolManager && typeof window.toolManager.registerTool === "function") {
    for (const tool of tools) {
      void Promise.resolve(
        window.toolManager.registerTool(
          {
            name: tool.name,
            naturalLanguageProperties: {
              title: tool.title,
              description: tool.description,
              inputSchema: tool.inputSchema,
              outputSchema: tool.outputSchema,
            },
            annotations: tool.annotations,
            execute: tool.execute,
          },
          { signal },
        ),
      ).catch(() => {});
    }
    return tools.length;
  }

  const legacyContext =
    (typeof document !== "undefined" && document.modelContext?.registerTool
      ? document.modelContext
      : undefined) ??
    (typeof navigator !== "undefined" && navigator.modelContext?.registerTool
      ? navigator.modelContext
      : undefined);

  if (legacyContext) {
    for (const tool of tools) {
      void Promise.resolve(
        legacyContext.registerTool(
          {
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: tool.annotations,
            execute: tool.execute,
          },
          { signal },
        ),
      ).catch(() => {});
    }
    return tools.length;
  }

  return 0;
}

export function WebMcpRegistrar() {
  useEffect(() => {
    const controller = new AbortController();
    registerWebMcpTools(controller.signal);
    return () => controller.abort();
  }, []);

  return null;
}
