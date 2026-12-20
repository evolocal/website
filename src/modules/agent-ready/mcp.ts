import { z } from "zod";

import type { Locale } from "@/lib/i18n/config";
import {
  FEED_ITEM_TYPES,
  HARDWARE_TIERS,
  PLATFORMS,
  PRICING_MODELS,
  TOOL_CATEGORY_IDS,
} from "@/modules/content/contracts";
import { localizeToolDetail, localizeToolListItem } from "@/modules/i18n/catalog";
import { queryStaticFeed, queryStaticTools, searchStaticSite } from "@/modules/static/client-query";

import {
  MCP_SERVER_NAME,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
  MCP_SUPPORTED_PROTOCOLS,
  normalizeSiteUrl,
} from "./constants";
import { matchBenchmarks } from "./search";
import type { AgentDataProvider } from "./types";

const jsonRpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

const initializeParamsSchema = z
  .object({
    protocolVersion: z.string().optional(),
  })
  .optional();

const callToolParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

const searchArgsSchema = z.object({
  query: z.string().trim().min(1).max(200),
  locale: z.enum(["en", "zh"]).default("en"),
  limit: z.number().int().min(1).max(20).default(8),
});

const listToolsArgsSchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(TOOL_CATEGORY_IDS).optional(),
  platform: z.enum(PLATFORMS).optional(),
  hardware: z.enum(HARDWARE_TIERS).optional(),
  pricing: z.enum(PRICING_MODELS).optional(),
  open: z.boolean().optional(),
  sort: z.enum(["recommended", "popular", "newest"]).default("recommended"),
  locale: z.enum(["en", "zh"]).default("en"),
  limit: z.number().int().min(1).max(50).default(15),
});

const toolDetailArgsSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  locale: z.enum(["en", "zh"]).default("en"),
});

const listBenchmarksArgsSchema = z.object({
  query: z.string().trim().max(120).optional(),
  hardware: z.string().trim().max(80).optional(),
  engine: z.string().trim().max(40).optional(),
  suite: z.string().trim().max(40).optional(),
  limit: z.number().int().min(1).max(50).default(15),
});

const listFeedArgsSchema = z.object({
  type: z.enum(FEED_ITEM_TYPES).optional(),
  sort: z.enum(["latest", "score"]).default("latest"),
  locale: z.enum(["en", "zh"]).default("en"),
  limit: z.number().int().min(1).max(50).default(15),
});

const MCP_TOOLS = [
  {
    name: "search_evolocal",
    title: "Search EvoLocal Lab",
    description:
      "Search across EvoLocal Lab's verified local AI tools, InferYard benchmarks, technical blog articles, and curated open-source feed updates.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords or natural-language search query." },
        locale: { type: "string", enum: ["en", "zh"], default: "en" },
        limit: { type: "integer", minimum: 1, maximum: 20, default: 8 },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: "list_local_ai_tools",
    title: "List Local AI Tools",
    description:
      "Filter verified local and self-hosted AI tools by category, OS platform, hardware tier, pricing model, open-source status, or keyword.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Optional keyword query." },
        category: {
          type: "string",
          enum: [...TOOL_CATEGORY_IDS],
          description: "Tool category slug.",
        },
        platform: { type: "string", enum: [...PLATFORMS] },
        hardware: { type: "string", enum: [...HARDWARE_TIERS] },
        pricing: { type: "string", enum: [...PRICING_MODELS] },
        open: { type: "boolean", description: "Filter to open-source tools only." },
        sort: { type: "string", enum: ["recommended", "popular", "newest"], default: "recommended" },
        locale: { type: "string", enum: ["en", "zh"], default: "en" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: "get_tool_detail",
    title: "Get Local AI Tool Detail",
    description:
      "Retrieve complete verified metadata for a specific local AI tool by slug (summary, highlights, hardware note, license, official links, verified date).",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Tool slug, e.g. ollama or llama-cpp." },
        locale: { type: "string", enum: ["en", "zh"], default: "en" },
      },
      required: ["slug"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: "list_benchmarks",
    title: "List InferYard Local Model Benchmarks",
    description:
      "Query InferYard official local AI model benchmarks across hardware and inference engines (pass rate, decode/output TPS, peak memory).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional model or artifact search term." },
        hardware: { type: "string", description: "Optional hardware substring filter (e.g. M4, RTX 4090)." },
        engine: { type: "string", description: "Optional inference engine filter (e.g. llama.cpp, mlx, ollama)." },
        suite: { type: "string", description: "Optional benchmark suite filter (e.g. zh-core)." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: "list_latest_feed",
    title: "List Curated Local AI Feed",
    description:
      "List recent curated open-source local AI releases, papers, and articles from whitelisted sources.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: [...FEED_ITEM_TYPES] },
        sort: { type: "string", enum: ["latest", "score"], default: "latest" },
        locale: { type: "string", enum: ["en", "zh"], default: "en" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
] as const;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
} as const;

function jsonRpcOk(id: string | number | null, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  httpStatus = 200,
): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    status: httpStatus,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function toolResult(payload: unknown, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

function localizedPrefix(locale: Locale): string {
  return locale === "zh" ? "/zh" : "";
}

async function executeTool(
  name: string,
  rawArgs: Record<string, unknown>,
  provider: AgentDataProvider,
  siteUrl: string,
) {
  const base = normalizeSiteUrl(siteUrl);

  switch (name) {
    case "search_evolocal": {
      const parsed = searchArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolResult({ error: "Invalid arguments", issues: parsed.error.issues }, true);
      }
      const { query, locale, limit } = parsed.data;
      const prefix = localizedPrefix(locale);
      const [tools, posts, feed, benchmarks] = await Promise.all([
        provider.getTools(),
        provider.getBlogPosts(locale),
        provider.getFeed(),
        provider.getBenchmarks(),
      ]);
      const siteHits = searchStaticSite({ tools, posts, feed }, { q: query, page: 1 }, limit);
      const benchHits = matchBenchmarks(benchmarks, query, limit);
      return toolResult({
        query,
        locale,
        tools: siteHits.tools.slice(0, limit).map((t) => {
          const localized = localizeToolListItem(t, locale);
          return { ...localized, url: `${base}${prefix}/tools/${localized.slug}` };
        }),
        benchmarks: benchHits.map((b) => ({ ...b, url: `${base}${prefix}/benchmarks` })),
        posts: siteHits.posts.slice(0, limit).map((p) => ({
          slug: p.slug,
          title: p.title,
          summary: p.summary,
          url: `${base}${prefix}/blog/${p.slug}`,
        })),
        feed: siteHits.items.slice(0, limit).map((item) => ({
          id: item.id,
          title: locale === "zh" && item.titleZh ? item.titleZh : item.title,
          summary: locale === "zh" && item.summaryZh ? item.summaryZh : item.excerpt,
          sourceName: item.sourceName,
          itemType: item.itemType,
          url: item.url,
        })),
      });
    }

    case "list_local_ai_tools": {
      const parsed = listToolsArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolResult({ error: "Invalid arguments", issues: parsed.error.issues }, true);
      }
      const args = parsed.data;
      const prefix = localizedPrefix(args.locale);
      const tools = await provider.getTools();
      const result = queryStaticTools(
        tools,
        {
          q: args.q ?? "",
          category: args.category,
          platform: args.platform,
          hardware: args.hardware,
          pricing: args.pricing,
          open: args.open === undefined ? undefined : args.open ? "true" : "false",
          sort: args.sort,
          page: 1,
        },
        args.limit,
      );
      return toolResult({
        total: result.total,
        items: result.items.map((item) => {
          const localized = localizeToolListItem(item, args.locale);
          return {
            slug: localized.slug,
            name: localized.name,
            tagline: localized.tagline,
            category: localized.category,
            platforms: localized.platforms,
            hardware: localized.hardware,
            pricing: localized.pricing,
            license: localized.license,
            isOpenSource: localized.isOpenSource,
            stars: localized.stars,
            url: `${base}${prefix}/tools/${localized.slug}`,
          };
        }),
      });
    }

    case "get_tool_detail": {
      const parsed = toolDetailArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolResult({ error: "Invalid arguments", issues: parsed.error.issues }, true);
      }
      const { slug, locale } = parsed.data;
      const detail = await provider.getToolDetail(slug);
      if (!detail) {
        return toolResult({ error: `Tool "${slug}" not found.` }, true);
      }
      const localized = localizeToolDetail(detail, locale);
      return toolResult({
        ...localized,
        url: `${base}${localizedPrefix(locale)}/tools/${localized.slug}`,
      });
    }

    case "list_benchmarks": {
      const parsed = listBenchmarksArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolResult({ error: "Invalid arguments", issues: parsed.error.issues }, true);
      }
      const args = parsed.data;
      let rows = await provider.getBenchmarks();
      if (args.query) {
        rows = matchBenchmarks(rows, args.query, rows.length);
      }
      if (args.hardware) {
        const needle = args.hardware.toLowerCase();
        rows = rows.filter((r) => r.hardwareLabel.toLowerCase().includes(needle));
      }
      if (args.engine) {
        const needle = args.engine.toLowerCase();
        rows = rows.filter((r) => r.engine.toLowerCase().includes(needle));
      }
      if (args.suite) {
        const needle = args.suite.toLowerCase();
        rows = rows.filter((r) => r.suite.toLowerCase() === needle);
      }
      return toolResult({
        total: rows.length,
        leaderboardUrl: `${base}/benchmarks`,
        items: rows.slice(0, args.limit),
      });
    }

    case "list_latest_feed": {
      const parsed = listFeedArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolResult({ error: "Invalid arguments", issues: parsed.error.issues }, true);
      }
      const args = parsed.data;
      const feed = await provider.getFeed();
      const result = queryStaticFeed(
        feed,
        { type: args.type, sort: args.sort, page: 1 },
        args.limit,
      );
      return toolResult({
        total: result.total,
        items: result.items.map((item) => ({
          id: item.id,
          title: args.locale === "zh" && item.titleZh ? item.titleZh : item.title,
          summary: args.locale === "zh" && item.summaryZh ? item.summaryZh : item.excerpt,
          sourceName: item.sourceName,
          itemType: item.itemType,
          score: item.score,
          publishedAt: item.publishedAt?.toISOString() ?? null,
          url: item.url,
        })),
      });
    }

    default:
      return null;
  }
}

export async function handleMcpRequest(
  request: Request,
  provider: AgentDataProvider,
  siteUrl: string,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== "POST") {
    const base = normalizeSiteUrl(siteUrl);
    return new Response(
      JSON.stringify({
        error: "Method Not Allowed",
        message: "Use HTTP POST with JSON-RPC 2.0 (MCP Streamable HTTP).",
        serverCard: `${base}/mcp/server-card`,
      }),
      {
        status: 405,
        headers: {
          ...CORS_HEADERS,
          Allow: "POST, OPTIONS",
          "Content-Type": "application/json; charset=utf-8",
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON payload", 400);
  }

  const parsed = jsonRpcRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonRpcError(null, -32600, "Invalid JSON-RPC 2.0 request", 400);
  }

  const { id, method, params } = parsed.data;
  const isNotification = id === undefined;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (isNotification) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  switch (method) {
    case "initialize": {
      const initParams = initializeParamsSchema.safeParse(params);
      const requestedVersion = initParams.success ? initParams.data?.protocolVersion : undefined;
      const protocolVersion =
        requestedVersion && (MCP_SUPPORTED_PROTOCOLS as readonly string[]).includes(requestedVersion)
          ? requestedVersion
          : MCP_SUPPORTED_PROTOCOLS[0];
      return jsonRpcOk(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: MCP_SERVER_NAME,
          title: MCP_SERVER_TITLE,
          version: MCP_SERVER_VERSION,
        },
        instructions:
          "Read-only MCP server for EvoLocal Lab. Query verified local AI tools, InferYard hardware benchmarks, technical articles, and curated open-source updates.",
      });
    }

    case "ping":
      return jsonRpcOk(id, {});

    case "tools/list":
      return jsonRpcOk(id, { tools: MCP_TOOLS });

    case "tools/call": {
      const callParsed = callToolParamsSchema.safeParse(params);
      if (!callParsed.success) {
        return jsonRpcError(id, -32602, "Invalid params: tool name is required");
      }
      const outcome = await executeTool(
        callParsed.data.name,
        callParsed.data.arguments ?? {},
        provider,
        siteUrl,
      );
      if (!outcome) {
        return jsonRpcError(id, -32602, `Unknown tool: ${callParsed.data.name}`);
      }
      return jsonRpcOk(id, outcome);
    }

    default:
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
  }
}
