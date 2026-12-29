import { z } from "zod";

import {
  FEED_ITEM_TYPES,
  HARDWARE_TIERS,
  PLATFORMS,
  PRICING_MODELS,
  TOOL_CATEGORY_IDS,
} from "@/modules/content/contracts";

export const searchArgsSchema = z
  .object({
    query: z.string().trim().min(1).max(200),
    locale: z.enum(["en", "zh"]).default("en"),
    limit: z.number().int().min(1).max(20).default(8),
  })
  .strict();

export const listToolsArgsSchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    category: z.enum(TOOL_CATEGORY_IDS).optional(),
    platform: z.enum(PLATFORMS).optional(),
    hardware: z.enum(HARDWARE_TIERS).optional(),
    pricing: z.enum(PRICING_MODELS).optional(),
    open: z.boolean().optional(),
    sort: z.enum(["recommended", "popular", "newest"]).default("recommended"),
    locale: z.enum(["en", "zh"]).default("en"),
    limit: z.number().int().min(1).max(50).default(15),
  })
  .strict();

export const toolDetailArgsSchema = z
  .object({
    slug: z.string().trim().min(1).max(120),
    locale: z.enum(["en", "zh"]).default("en"),
  })
  .strict();

export const listBenchmarksArgsSchema = z
  .object({
    query: z.string().trim().max(120).optional(),
    hardware: z.string().trim().max(80).optional(),
    engine: z.string().trim().max(40).optional(),
    suite: z.string().trim().max(40).optional(),
    track: z.enum(["core", "vision", "os-ops", "agent"]).optional(),
    limit: z.number().int().min(1).max(50).default(15),
  })
  .strict();

export const listFeedArgsSchema = z
  .object({
    type: z.enum(FEED_ITEM_TYPES).optional(),
    sort: z.enum(["latest", "score"]).default("latest"),
    locale: z.enum(["en", "zh"]).default("en"),
    limit: z.number().int().min(1).max(50).default(15),
  })
  .strict();

export const MCP_TOOLS = [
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
      additionalProperties: false,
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
      additionalProperties: false,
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
      additionalProperties: false,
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
        track: {
          type: "string",
          enum: ["core", "vision", "os-ops", "agent"],
          description: "Optional leaderboard track slug (core, vision, os-ops, agent).",
        },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
      },
      additionalProperties: false,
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
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
] as const;
