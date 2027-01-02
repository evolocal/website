import {
  FEED_ITEM_TYPES,
  HARDWARE_TIERS,
  PLATFORMS,
  PRICING_MODELS,
  TOOL_CATEGORY_IDS,
  type FeedItemType,
  type HardwareTier,
  type Platform,
  type PricingModel,
  type ToolCategoryId,
} from "@/modules/content/contracts";

export interface McpValidationIssue {
  code: string;
  path: Array<string | number>;
  message: string;
  keys?: string[];
}

export type SafeParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: McpValidationIssue[] } };

export interface SafeParser<T> {
  safeParse: (raw: unknown) => SafeParseResult<T>;
}

const LOCALES = ["en", "zh"] as const;
const TOOL_SORTS = ["recommended", "popular", "newest"] as const;
const TRACKS = ["core", "vision", "os-ops", "agent"] as const;
const FEED_SORTS = ["latest", "score"] as const;

type McpLocale = (typeof LOCALES)[number];
type McpToolSort = (typeof TOOL_SORTS)[number];
type McpTrack = (typeof TRACKS)[number];
type McpFeedSort = (typeof FEED_SORTS)[number];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fail(issues: McpValidationIssue[]): SafeParseResult<never> {
  return { success: false, error: { issues } };
}

function checkAllowedKeys(
  raw: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  issues: McpValidationIssue[],
): void {
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    issues.push({
      code: "unrecognized_keys",
      path: [],
      keys: unknown,
      message: `Unrecognized key(s) in object: ${unknown.map((k) => `'${k}'`).join(", ")}`,
    });
  }
}

function parseRequiredTrimmedString(
  raw: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  issues: McpValidationIssue[],
): string {
  const value = raw[key];
  if (typeof value !== "string") {
    issues.push({ code: "invalid_type", path: [key], message: `Expected string for ${key}` });
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length < min) {
    issues.push({ code: "too_small", path: [key], message: `${key} must be at least ${min} character(s)` });
  } else if (trimmed.length > max) {
    issues.push({ code: "too_big", path: [key], message: `${key} must be at most ${max} character(s)` });
  }
  return trimmed;
}

function parseOptionalTrimmedString(
  raw: Record<string, unknown>,
  key: string,
  max: number,
  issues: McpValidationIssue[],
): string | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    issues.push({ code: "invalid_type", path: [key], message: `Expected string for ${key}` });
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    issues.push({ code: "too_big", path: [key], message: `${key} must be at most ${max} character(s)` });
    return undefined;
  }
  return trimmed;
}

function parseOptionalEnum<T extends string>(
  raw: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  issues: McpValidationIssue[],
): T | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  const match = typeof value === "string" ? allowed.find((item) => item === value) : undefined;
  if (match === undefined) {
    issues.push({ code: "invalid_value", path: [key], message: `Invalid value for ${key}` });
    return undefined;
  }
  return match;
}

function parseDefaultEnum<T extends string>(
  raw: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback: T,
  issues: McpValidationIssue[],
): T {
  const parsed = parseOptionalEnum(raw, key, allowed, issues);
  return parsed ?? fallback;
}

function parseDefaultIntRange(
  raw: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fallback: number,
  issues: McpValidationIssue[],
): number {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    issues.push({ code: "invalid_type", path: [key], message: `Expected integer for ${key}` });
    return fallback;
  }
  if (value < min) {
    issues.push({ code: "too_small", path: [key], message: `${key} must be >= ${min}` });
  } else if (value > max) {
    issues.push({ code: "too_big", path: [key], message: `${key} must be <= ${max}` });
  }
  return value;
}

function parseOptionalBoolean(
  raw: Record<string, unknown>,
  key: string,
  issues: McpValidationIssue[],
): boolean | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    issues.push({ code: "invalid_type", path: [key], message: `Expected boolean for ${key}` });
    return undefined;
  }
  return value;
}

function makeStrictObjectParser<T>(
  allowedKeys: readonly string[],
  parseFields: (raw: Record<string, unknown>, issues: McpValidationIssue[]) => T,
): SafeParser<T> {
  const allowed = new Set(allowedKeys);
  const parse = (raw: unknown): SafeParseResult<T> => {
    if (!isPlainObject(raw)) {
      return fail([{ code: "invalid_type", path: [], message: "Expected object" }]);
    }
    const issues: McpValidationIssue[] = [];
    checkAllowedKeys(raw, allowed, issues);
    const data = parseFields(raw, issues);
    if (issues.length > 0) return fail(issues);
    return { success: true, data };
  };
  return { safeParse: parse };
}

export interface SearchArgs {
  query: string;
  locale: McpLocale;
  limit: number;
}

interface ListToolsFilterFacets {
  q?: string;
  category?: ToolCategoryId;
  platform?: Platform;
}

interface ListToolsConstraintFacets {
  hardware?: HardwareTier;
  pricing?: PricingModel;
  open?: boolean;
}

export interface ListToolsArgs extends ListToolsFilterFacets, ListToolsConstraintFacets {
  sort: McpToolSort;
  locale: McpLocale;
  limit: number;
}

export interface ToolDetailArgs {
  slug: string;
  locale: McpLocale;
}

interface ListBenchmarksTargetFilters {
  query?: string;
  hardware?: string;
  engine?: string;
}

interface ListBenchmarksSuiteFilters {
  suite?: string;
  track?: McpTrack;
}

export interface ListBenchmarksArgs extends ListBenchmarksTargetFilters, ListBenchmarksSuiteFilters {
  limit: number;
}

export interface ListFeedArgs {
  type?: FeedItemType;
  sort: McpFeedSort;
  locale: McpLocale;
  limit: number;
}

export const searchArgsSchema: SafeParser<SearchArgs> = makeStrictObjectParser(
  ["query", "locale", "limit"],
  (raw, issues) => ({
    query: parseRequiredTrimmedString(raw, "query", 1, 200, issues),
    locale: parseDefaultEnum(raw, "locale", LOCALES, "en", issues),
    limit: parseDefaultIntRange(raw, "limit", 1, 20, 8, issues),
  }),
);

export const listToolsArgsSchema: SafeParser<ListToolsArgs> = makeStrictObjectParser(
  ["q", "category", "platform", "hardware", "pricing", "open", "sort", "locale", "limit"],
  (raw, issues) => ({
    q: parseOptionalTrimmedString(raw, "q", 120, issues),
    category: parseOptionalEnum(raw, "category", TOOL_CATEGORY_IDS, issues),
    platform: parseOptionalEnum(raw, "platform", PLATFORMS, issues),
    hardware: parseOptionalEnum(raw, "hardware", HARDWARE_TIERS, issues),
    pricing: parseOptionalEnum(raw, "pricing", PRICING_MODELS, issues),
    open: parseOptionalBoolean(raw, "open", issues),
    sort: parseDefaultEnum(raw, "sort", TOOL_SORTS, "recommended", issues),
    locale: parseDefaultEnum(raw, "locale", LOCALES, "en", issues),
    limit: parseDefaultIntRange(raw, "limit", 1, 50, 15, issues),
  }),
);

export const toolDetailArgsSchema: SafeParser<ToolDetailArgs> = makeStrictObjectParser(
  ["slug", "locale"],
  (raw, issues) => ({
    slug: parseRequiredTrimmedString(raw, "slug", 1, 120, issues),
    locale: parseDefaultEnum(raw, "locale", LOCALES, "en", issues),
  }),
);

export const listBenchmarksArgsSchema: SafeParser<ListBenchmarksArgs> = makeStrictObjectParser(
  ["query", "hardware", "engine", "suite", "track", "limit"],
  (raw, issues) => ({
    query: parseOptionalTrimmedString(raw, "query", 120, issues),
    hardware: parseOptionalTrimmedString(raw, "hardware", 80, issues),
    engine: parseOptionalTrimmedString(raw, "engine", 40, issues),
    suite: parseOptionalTrimmedString(raw, "suite", 40, issues),
    track: parseOptionalEnum(raw, "track", TRACKS, issues),
    limit: parseDefaultIntRange(raw, "limit", 1, 50, 15, issues),
  }),
);

export const listFeedArgsSchema: SafeParser<ListFeedArgs> = makeStrictObjectParser(
  ["type", "sort", "locale", "limit"],
  (raw, issues) => ({
    type: parseOptionalEnum(raw, "type", FEED_ITEM_TYPES, issues),
    sort: parseDefaultEnum(raw, "sort", FEED_SORTS, "latest", issues),
    locale: parseDefaultEnum(raw, "locale", LOCALES, "en", issues),
    limit: parseDefaultIntRange(raw, "limit", 1, 50, 15, issues),
  }),
);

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
