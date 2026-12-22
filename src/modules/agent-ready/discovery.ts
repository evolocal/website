import { INFERYARD_REPO_URL } from "@/lib/site";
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

export function buildOpenApiDocument(siteUrl: string) {
  const base = normalizeSiteUrl(siteUrl);
  return {
    openapi: "3.1.0",
    info: {
      title: "EvoLocal Lab Public API",
      version: MCP_SERVER_VERSION,
      description:
        "Read-only machine-readable endpoints for EvoLocal Lab: verified local AI tools, InferYard hardware benchmarks, curated open-source updates, bilingual blog posts, Markdown negotiation, Search for Agents, and Streamable HTTP MCP.",
      contact: {
        name: "EvoLocal Lab",
        url: base,
      },
      license: {
        name: "MIT",
        url: INFERYARD_REPO_URL,
      },
    },
    servers: [{ url: base, description: "EvoLocal Lab Production" }],
    paths: {
      "/.well-known/search": {
        get: {
          operationId: "searchSiteForAgents",
          summary: "Search EvoLocal Lab content in Markdown",
          description:
            "Search verified local AI tools, InferYard benchmarks, blog posts, and curated feed items. Returns Markdown starting with `# Search results`.",
          parameters: [
            {
              name: "q",
              in: "query",
              required: true,
              description: "Keywords or natural-language search query.",
              schema: { type: "string", minLength: 1 },
            },
            {
              name: "lang",
              in: "query",
              required: false,
              description: "Preferred output language (`en` or `zh`).",
              schema: { type: "string", enum: ["en", "zh"], default: "en" },
            },
            {
              name: "limit",
              in: "query",
              required: false,
              description: "Maximum items per section (1-20).",
              schema: { type: "integer", minimum: 1, maximum: 20, default: 8 },
            },
          ],
          responses: {
            "200": {
              description: "Markdown search results",
              headers: {
                "Accept-Query": {
                  description: "Supported query parameter for Search for Agents",
                  schema: { type: "string" },
                },
                "x-markdown-tokens": {
                  description: "Estimated token count of the Markdown body",
                  schema: { type: "integer" },
                },
              },
              content: {
                "text/markdown": {
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: "Missing or empty query parameter `q`",
              content: {
                "text/markdown": {
                  schema: { type: "string" },
                },
              },
            },
          },
        },
      },
      "/mcp": {
        post: {
          operationId: "invokeMcpEndpoint",
          summary: "Streamable HTTP MCP JSON-RPC endpoint",
          description:
            "Read-only Model Context Protocol server exposing `search_evolocal`, `list_local_ai_tools`, `get_tool_detail`, `list_benchmarks`, and `list_latest_feed`.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["jsonrpc", "method"],
                  properties: {
                    jsonrpc: { type: "string", enum: ["2.0"] },
                    id: { type: ["string", "number", "null"] },
                    method: { type: "string" },
                    params: { type: "object" },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "JSON-RPC 2.0 response payload",
              content: {
                "application/json": {
                  schema: { type: "object" },
                },
              },
            },
          },
        },
      },
      "/data/tools.json": {
        get: {
          operationId: "getToolsSnapshot",
          summary: "Get verified local AI tools snapshot and facets",
          responses: {
            "200": {
              description: "Published local AI tools and filter facets",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/data/tools-full.json": {
        get: {
          operationId: "getFullToolsSnapshot",
          summary: "Get detailed verified local AI tool records",
          responses: {
            "200": {
              description: "Detailed tool records with summaries, highlights, and official URLs",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/data/benchmarks.json": {
        get: {
          operationId: "getOfficialBenchmarksSnapshot",
          summary: "Get InferYard official benchmark snapshot",
          responses: {
            "200": {
              description: "Official InferYard benchmark entries across local hardware",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/data/blog.json": {
        get: {
          operationId: "getBlogPostsEn",
          summary: "Get English blog post index",
          responses: {
            "200": {
              description: "English blog post summaries",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/data/blog.zh.json": {
        get: {
          operationId: "getBlogPostsZh",
          summary: "Get Chinese blog post index",
          responses: {
            "200": {
              description: "Chinese blog post summaries",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/data/feed.json": {
        get: {
          operationId: "getFeedSnapshot",
          summary: "Get curated local AI updates snapshot",
          responses: {
            "200": {
              description: "Approved local AI feed items and facets",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/data/meta.json": {
        get: {
          operationId: "getSiteMeta",
          summary: "Get public content fingerprint and counts",
          responses: {
            "200": {
              description: "Content hash, catalog digest, timestamp, and public counts",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/llms.txt": {
        get: {
          operationId: "getLlmsTxt",
          summary: "Get LLM-oriented site index",
          responses: {
            "200": {
              description: "Markdown overview per llmstxt.org",
              content: { "text/plain": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/llms-full.txt": {
        get: {
          operationId: "getLlmsFullTxt",
          summary: "Get full single-file knowledge corpus for LLMs",
          responses: {
            "200": {
              description: "Structured full-site Markdown digest",
              content: { "text/plain": { schema: { type: "string" } } },
            },
          },
        },
      },
    },
  };
}
