import { SECURITY_HEADERS } from "../../lib/security-headers";

export const CONTENT_SIGNAL_DIRECTIVE = "ai-train=yes, search=yes, ai-input=yes";

export const AI_SEARCH_BOTS = [
  "OAI-SearchBot",
  "Claude-SearchBot",
  "PerplexityBot",
  "Amzn-SearchBot",
  "DuckAssistBot",
  "Meta-WebIndexer",
] as const;

export const AI_TRAINING_BOTS = [
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Bytespider",
  "Amazonbot",
] as const;

export const AI_USER_FETCHERS = [
  "ChatGPT-User",
  "Claude-User",
  "Perplexity-User",
  "Amzn-User",
  "Meta-ExternalFetcher",
  "MistralAI-User",
] as const;

export const DISCOVERY_LINK_HEADER = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
  '</.well-known/agent-skills/index.json>; rel="describedby"',
  '</llms.txt>; rel="describedby"',
  '</mcp/server-card>; rel="service-desc"',
  '</openapi.json>; rel="service-desc"',
].join(", ");

export const SEARCH_FOR_AGENTS_INSTRUCTIONS =
  "Use this search API to find relevant content across EvoLocal Lab (verified local AI tools, InferYard hardware benchmarks, blog articles, and open-source updates) with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.";

export const SEARCH_FOR_AGENTS_DOCS_URL =
  "https://developers.cloudflare.com/ai-search/how-to/search-for-agents/";

export const MCP_SERVER_NAME = "ai.evolocal/hub";
export const MCP_SERVER_TITLE = "EvoLocal Lab";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_SERVER_DESCRIPTION =
  "Query verified local AI tools, InferYard hardware benchmarks, blog posts, and open-source feeds.";
export const MCP_SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

export const AGENT_SKILLS_SCHEMA_URL = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";
export const MCP_SERVER_CARD_SCHEMA_URL =
  "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const AI_CATALOG_SPEC_VERSION = "0.9";

export const AGENT_SEARCH_META_TAGS = (siteUrl: string) => {
  const base = normalizeSiteUrl(siteUrl);
  return {
    instructions: SEARCH_FOR_AGENTS_INSTRUCTIONS,
    endpoint: `${base}/.well-known/search?q={query}`,
    method: "GET",
    documentation: SEARCH_FOR_AGENTS_DOCS_URL,
  } as const;
};

export function normalizeSiteUrl(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

export function extractSiteHostname(siteUrl: string): string {
  try {
    return new URL(normalizeSiteUrl(siteUrl)).hostname.toLowerCase();
  } catch {
    return "evolocal.ai";
  }
}

export function estimateMarkdownTokens(markdown: string): number {
  const trimmed = markdown.trim();
  if (!trimmed) return 1;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function parseQuality(params: string[]): number {
  for (const param of params) {
    const [rawKey, rawVal] = param.split("=");
    if (rawKey?.trim().toLowerCase() !== "q") continue;
    const parsed = Number(rawVal?.trim());
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
      return parsed;
    }
    return 0;
  }
  return 1;
}

export function acceptsMarkdown(acceptHeader: string | null | undefined): boolean {
  if (!acceptHeader) return false;
  let markdownQuality = -1;
  let htmlQuality = -1;

  for (const part of acceptHeader.split(",")) {
    const [rawRange, ...params] = part.split(";");
    const range = rawRange?.trim().toLowerCase();
    if (!range) continue;
    const quality = parseQuality(params);
    if (range === "text/markdown" || range === "text/x-markdown") {
      markdownQuality = Math.max(markdownQuality, quality);
    } else if (range === "text/html" || range === "application/xhtml+xml") {
      htmlQuality = Math.max(htmlQuality, quality);
    }
  }

  if (markdownQuality <= 0) return false;
  if (htmlQuality < 0) return true;
  return markdownQuality >= htmlQuality;
}

const STATIC_PAGE_KINDS: ReadonlyMap<string, ParsedMarkdownKind> = new Map([
  ["/", "home"],
  ["/directory", "directory"],
  ["/benchmarks", "benchmarks"],
  ["/benchmarks/core", "benchmarks-track"],
  ["/benchmarks/vision", "benchmarks-track"],
  ["/benchmarks/os-ops", "benchmarks-track"],
  ["/benchmarks/agent", "benchmarks-track"],
  ["/benchmarks/hardware", "benchmarks-hardware"],
  ["/benchmarks/submissions", "benchmarks-submissions"],
  ["/benchmarks/pelican", "pelican"],
  ["/blog", "blog-list"],
  ["/feed", "feed"],
  ["/about", "about"],
]);

const SAFE_SLUG = /^[a-z0-9][a-z0-9._-]*$/i;

type CoreAgentPageKind = "home" | "directory" | "benchmarks" | "pelican";
type BenchmarksSubPageKind =
  | "benchmarks-track"
  | "benchmarks-hardware"
  | "benchmarks-submissions";
type AgentPageKind = CoreAgentPageKind | BenchmarksSubPageKind;
type AgentContentKind = "blog-list" | "blog-detail" | "tool-detail" | "feed";
type ParsedMarkdownKind = AgentPageKind | AgentContentKind | "about";

export interface ParsedMarkdownTarget {
  locale: "en" | "zh";
  canonicalPath: string;
  assetPath: string;
  kind: ParsedMarkdownKind;
  slug?: string;
}

export function parseMarkdownRoute(pathname: string): ParsedMarkdownTarget | null {
  let clean = pathname.trim();
  if (!clean.startsWith("/")) return null;
  if (clean.length > 1 && clean.endsWith("/")) {
    clean = clean.slice(0, -1);
  }
  if (/\.xml$/i.test(clean)) return null;
  if (clean.endsWith(".md")) {
    clean = clean.slice(0, -3) || "/";
    if (clean === "/index") clean = "/";
    if (clean === "/zh/index") clean = "/zh";
  }
  if (/\.xml$/i.test(clean)) return null;

  let locale: "en" | "zh" = "en";
  let basePath = clean;
  if (clean === "/zh") {
    locale = "zh";
    basePath = "/";
  } else if (clean.startsWith("/zh/")) {
    locale = "zh";
    basePath = clean.slice(3) || "/";
  }

  const localePrefix = locale === "zh" ? "/zh" : "";
  const staticKind = STATIC_PAGE_KINDS.get(basePath);
  if (staticKind !== undefined) {
    const assetSlug = basePath === "/" ? "/index" : basePath;
    return {
      locale,
      canonicalPath: basePath === "/" ? localePrefix || "/" : `${localePrefix}${basePath}`,
      assetPath: `/md${localePrefix}${assetSlug}.md`,
      kind: staticKind,
    };
  }

  const toolMatch = /^\/tools\/([^/]+)$/.exec(basePath);
  const toolSlug = toolMatch?.[1];
  if (toolSlug && SAFE_SLUG.test(toolSlug)) {
    return {
      locale,
      canonicalPath: `${localePrefix}/tools/${toolSlug}`,
      assetPath: `/md${localePrefix}/tools/${toolSlug}.md`,
      kind: "tool-detail",
      slug: toolSlug,
    };
  }

  const blogMatch = /^\/blog\/([^/]+)$/.exec(basePath);
  const blogSlug = blogMatch?.[1];
  if (blogSlug && SAFE_SLUG.test(blogSlug)) {
    return {
      locale,
      canonicalPath: `${localePrefix}/blog/${blogSlug}`,
      assetPath: `/md${localePrefix}/blog/${blogSlug}.md`,
      kind: "blog-detail",
      slug: blogSlug,
    };
  }

  return null;
}

export function buildMarkdownResponseHeaders(
  markdown: string,
  extraHeaders?: Record<string, string>,
): Record<string, string> {
  return {
    "Content-Type": "text/markdown; charset=utf-8",
    Vary: "Accept",
    "x-markdown-tokens": String(estimateMarkdownTokens(markdown)),
    "Content-Signal": CONTENT_SIGNAL_DIRECTIVE,
    Link: DISCOVERY_LINK_HEADER,
    "Cache-Control": "public, max-age=300, must-revalidate",
    ...extraHeaders,
  };
}

export function withSecurityHeaders(response: Response, noindex = false): Response {
  const headers = new Headers(response.headers);
  for (const { key, value } of SECURITY_HEADERS) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  if (noindex && !headers.has("X-Robots-Tag")) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
