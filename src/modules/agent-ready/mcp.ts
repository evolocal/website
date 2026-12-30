import { z } from "zod";

import type { Locale } from "@/lib/i18n/config";
import { createLogger, serializeError } from "@/lib/logger";
import { BENCHMARK_TRACK_SPECS } from "@/modules/community/benchmark-tracks";
import { localizeToolDetail, localizeToolListItem } from "@/modules/i18n/catalog";
import { queryStaticFeed, queryStaticTools } from "@/modules/static/client-query";

import {
  MCP_SERVER_NAME,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
  MCP_SUPPORTED_PROTOCOLS,
  normalizeSiteUrl,
  withSecurityHeaders,
} from "./constants";
import {
  listBenchmarksArgsSchema,
  listFeedArgsSchema,
  listToolsArgsSchema,
  MCP_TOOLS,
  searchArgsSchema,
  toolDetailArgsSchema,
} from "./mcp-tools";
import { matchBenchmarks, searchAgentSite } from "./search";
import type { AgentDataProvider } from "./types";

export { MCP_TOOLS };

const logger = createLogger("agent-ready:mcp");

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

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
} as const;

function jsonRpcOk(id: string | number | null, result: unknown): Response {
  return withSecurityHeaders(
    new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }),
  );
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  httpStatus = 200,
): Response {
  return withSecurityHeaders(
    new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
      status: httpStatus,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }),
  );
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
      const siteHits = searchAgentSite({ tools, posts, feed }, query, limit);
      const benchHits = matchBenchmarks(benchmarks, query, limit);
      return toolResult({
        query,
        locale,
        tools: siteHits.tools.map((t) => {
          const localized = localizeToolListItem(t, locale);
          return { ...localized, url: `${base}${prefix}/tools/${localized.slug}` };
        }),
        benchmarks: benchHits.map((b) => ({ ...b, url: `${base}${prefix}/benchmarks` })),
        posts: siteHits.posts.map((p) => ({
          slug: p.slug,
          title: p.title,
          summary: p.summary,
          url: `${base}${prefix}/blog/${p.slug}`,
        })),
        feed: siteHits.items.map((item) => ({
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
      if (args.track) {
        const suiteId = BENCHMARK_TRACK_SPECS[args.track].suiteId;
        rows = rows.filter((r) => r.suite.toLowerCase() === suiteId);
      }
      const leaderboardUrl = args.track
        ? `${base}/benchmarks/${args.track}`
        : `${base}/benchmarks`;
      return toolResult({
        total: rows.length,
        leaderboardUrl,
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
    return withSecurityHeaders(new Response(null, { status: 204, headers: CORS_HEADERS }));
  }

  if (request.method !== "POST") {
    const base = normalizeSiteUrl(siteUrl);
    return withSecurityHeaders(
      new Response(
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
      ),
    );
  }

  const startedAt = Date.now();
  let body: unknown;
  try {
    body = await request.json();
  } catch (err) {
    logger.warn("mcp_jsonrpc_invalid_request", {
      method: request.method,
      reason: "invalid_json",
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return jsonRpcError(null, -32700, "Parse error: invalid JSON payload", 400);
  }

  const parsed = jsonRpcRequestSchema.safeParse(body);
  if (!parsed.success) {
    const rawMethod =
      body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      "method" in body &&
      typeof body.method === "string"
        ? body.method
        : undefined;
    logger.warn("mcp_jsonrpc_invalid_request", {
      method: rawMethod,
      reason: "invalid_jsonrpc",
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(parsed.error),
    });
    return jsonRpcError(null, -32600, "Invalid JSON-RPC 2.0 request", 400);
  }

  const { id, method, params } = parsed.data;
  const isNotification = id === undefined;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return withSecurityHeaders(new Response(null, { status: 202, headers: CORS_HEADERS }));
  }

  if (isNotification) {
    return withSecurityHeaders(new Response(null, { status: 202, headers: CORS_HEADERS }));
  }

  switch (method) {
    case "initialize": {
      const initParams = initializeParamsSchema.safeParse(params);
      const requestedVersion = initParams.success ? initParams.data?.protocolVersion : undefined;
      const protocolVersion =
        requestedVersion && MCP_SUPPORTED_PROTOCOLS.some((protocol) => protocol === requestedVersion)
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
        logger.warn("mcp_jsonrpc_invalid_request", {
          method,
          reason: "invalid_tool_params",
          elapsed_ms: Date.now() - startedAt,
          error: serializeError(callParsed.error),
        });
        return jsonRpcError(id, -32602, "Invalid params: tool name is required");
      }
      try {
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
      } catch (err) {
        logger.error("mcp_tool_failed", {
          method,
          tool: callParsed.data.name,
          elapsed_ms: Date.now() - startedAt,
          error: serializeError(err),
        });
        if (err instanceof Error && err.name === "WorkerAssetLoadError") {
          throw err;
        }
        return jsonRpcError(id, -32603, "Internal error", 500);
      }
    }

    default:
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
  }
}
