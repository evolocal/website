import { DEFAULT_CATALOG_BUNDLE_URL } from "@/modules/community/official-catalog";

import {
  AI_CATALOG_SPEC_VERSION,
  AI_SEARCH_BOTS,
  AI_TRAINING_BOTS,
  AI_USER_FETCHERS,
  CONTENT_SIGNAL_DIRECTIVE,
  extractSiteHostname,
  MCP_SERVER_CARD_SCHEMA_URL,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_NAME,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
  normalizeSiteUrl,
} from "./constants";

export { buildOpenApiDocument } from "./discovery-openapi";

const DISALLOWED_PATHS = ["/admin", "/api", "/search", "/zh/search"] as const;

export function renderRobotsTxt(siteUrl: string, noindex = false): string {
  if (noindex) {
    return ["User-Agent: *", "Disallow: /", ""].join("\n");
  }

  const base = normalizeSiteUrl(siteUrl);
  const lines: string[] = [
    `# EvoLocal Lab — Agent-Ready Local AI Community (${base})`,
    "# Public tools, InferYard benchmarks, blog posts, and curated updates welcome AI search and agents.",
    "",
    "User-Agent: *",
    "Allow: /",
    ...DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    `Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    "",
    "# AI Search Crawlers",
    ...AI_SEARCH_BOTS.map((bot) => `User-agent: ${bot}`),
    "Allow: /",
    ...DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    `Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    "",
    "# AI Training Crawlers",
    ...AI_TRAINING_BOTS.map((bot) => `User-agent: ${bot}`),
    "Allow: /",
    ...DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    `Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    "",
    "# User-Triggered AI Fetchers",
    ...AI_USER_FETCHERS.map((bot) => `User-agent: ${bot}`),
    "Allow: /",
    ...DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
    `Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    "",
    `Sitemap: ${base}/sitemap.xml`,
    `Agentmap: ${base}/.well-known/ai-catalog.json`,
    "",
  ];

  return lines.join("\n");
}

export function buildApiCatalog(siteUrl: string) {
  const base = normalizeSiteUrl(siteUrl);
  return {
    linkset: [
      {
        anchor: `${base}/mcp`,
        "service-desc": [
          {
            href: `${base}/mcp/server-card`,
            type: "application/mcp-server-card+json",
          },
        ],
        "service-doc": [
          {
            href: `${base}/llms.txt`,
            type: "text/plain",
          },
        ],
      },
      {
        anchor: `${base}/.well-known/search`,
        "service-desc": [
          {
            href: `${base}/openapi.json`,
            type: "application/openapi+json",
          },
        ],
        "service-doc": [
          {
            href: `${base}/llms.txt`,
            type: "text/plain",
          },
        ],
      },
      {
        anchor: `${base}/data/tools.json`,
        "service-desc": [
          {
            href: `${base}/openapi.json`,
            type: "application/openapi+json",
          },
        ],
        "service-doc": [
          {
            href: `${base}/llms-full.txt`,
            type: "text/plain",
          },
        ],
        status: [
          {
            href: `${base}/data/meta.json`,
            type: "application/json",
          },
        ],
      },
      {
        anchor: `${base}/data/feed.json`,
        "service-desc": [
          {
            href: `${base}/openapi.json`,
            type: "application/openapi+json",
          },
        ],
        "service-doc": [
          {
            href: `${base}/feed.xml`,
            type: "application/rss+xml",
          },
        ],
      },
      {
        anchor: DEFAULT_CATALOG_BUNDLE_URL,
        "service-desc": [
          {
            href: `${base}/openapi.json`,
            type: "application/openapi+json",
          },
        ],
        "service-doc": [
          {
            href: `${base}/benchmarks`,
            type: "text/html",
          },
        ],
      },
    ],
  };
}

export function buildMcpServerCard(siteUrl: string) {
  const base = normalizeSiteUrl(siteUrl);
  return {
    $schema: MCP_SERVER_CARD_SCHEMA_URL,
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
    title: MCP_SERVER_TITLE,
    description: MCP_SERVER_DESCRIPTION,
    websiteUrl: base,
    icons: [
      {
        src: `${base}/icon.svg`,
        mimeType: "image/svg+xml",
        sizes: ["any"],
      },
    ],
    remotes: [
      {
        type: "streamable-http",
        url: `${base}/mcp`,
      },
    ],
  };
}

export function buildAiCatalog(siteUrl: string) {
  const base = normalizeSiteUrl(siteUrl);
  const host = extractSiteHostname(base);
  return {
    specVersion: AI_CATALOG_SPEC_VERSION,
    host: {
      displayName: "EvoLocal Lab",
      identifier: host,
      documentationUrl: `${base}/llms-full.txt`,
    },
    entries: [
      {
        identifier: `urn:air:${host}:hub:mcp`,
        displayName: "EvoLocal Lab MCP Server",
        type: "application/mcp-server-card+json",
        url: `${base}/mcp/server-card`,
        description:
          "Read-only MCP server for searching verified local AI tools, InferYard hardware benchmarks, blog articles, and open-source feeds.",
        capabilities: [
          "search_evolocal",
          "list_local_ai_tools",
          "get_tool_detail",
          "list_benchmarks",
          "list_latest_feed",
        ],
        representativeQueries: [
          "find verified open-source local AI inference tools for macOS",
          "compare InferYard local LLM benchmark speed and pass rate across GPUs",
          "get the latest local AI releases and technical articles from EvoLocal Lab",
        ],
      },
      {
        identifier: `urn:air:${host}:explore-local-ai-tools:skill`,
        displayName: "explore-local-ai-tools",
        type: "application/agent-skills+md",
        url: `${base}/.well-known/agent-skills/explore-local-ai-tools/SKILL.md`,
        description:
          "Discover and filter verified local AI tools by category, platform, hardware tier, pricing, and license.",
        representativeQueries: [
          "which local LLM tools run on CPU only",
          "list open-source local RAG and coding assistant tools",
          "get verified details and official links for ollama or llama.cpp",
        ],
      },
      {
        identifier: `urn:air:${host}:compare-local-benchmarks:skill`,
        displayName: "compare-local-benchmarks",
        type: "application/agent-skills+md",
        url: `${base}/.well-known/agent-skills/compare-local-benchmarks/SKILL.md`,
        description:
          "Query InferYard local model benchmark leaderboards, hardware metrics, and CLI/Studio benchmark workflows.",
        representativeQueries: [
          "compare local LLM tokens per second on Apple Silicon and NVIDIA GPUs",
          "how do I benchmark local models with InferYard",
          "find models with highest pass rate on InferYard zh-core suite",
        ],
      },
      {
        identifier: `urn:air:${host}:track-local-ai-updates:skill`,
        displayName: "track-local-ai-updates",
        type: "application/agent-skills+md",
        url: `${base}/.well-known/agent-skills/track-local-ai-updates/SKILL.md`,
        description:
          "Read curated local AI open-source releases, papers, and bilingual technical articles via JSON, RSS, or Markdown.",
        representativeQueries: [
          "latest local AI open-source releases this week",
          "read EvoLocal Lab hardware math and KV cache blog posts in Markdown",
          "subscribe to EvoLocal Lab English or Chinese local AI feed",
        ],
      },
      {
        identifier: `urn:air:${host}:benchmark-and-submit-model:skill`,
        displayName: "benchmark-and-submit-model",
        type: "application/agent-skills+md",
        url: `${base}/.well-known/agent-skills/benchmark-and-submit-model/SKILL.md`,
        description:
          "Install or launch InferYard CLI/Studio, run a compliant formal local model benchmark with recorded launch arguments, and upload verified results to EvoLocal Lab.",
        representativeQueries: [
          "install InferYard CLI and benchmark my local LLM",
          "how do I submit my local model benchmark and launch parameters to EvoLocal Lab",
          "run formal zh-core benchmark with InferYard and upload to community leaderboard",
        ],
      },
      {
        identifier: `urn:air:${host}:public-data:openapi`,
        displayName: "EvoLocal Lab Public Read-Only API",
        type: "application/openapi+json",
        url: `${base}/openapi.json`,
        description:
          "OpenAPI 3.1 specification for EvoLocal Lab search, MCP, static catalog snapshots, and Markdown documentation endpoints.",
        representativeQueries: [
          "fetch EvoLocal Lab OpenAPI schema for public tools and feed snapshots",
          "search EvoLocal Lab via the /.well-known/search markdown endpoint",
          "download verified local AI tools JSON dataset",
        ],
      },
    ],
  };
}
