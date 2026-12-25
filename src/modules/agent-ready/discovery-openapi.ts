import { INFERYARD_REPO_URL } from "@/lib/site";

import { MCP_SERVER_VERSION, normalizeSiteUrl } from "./constants";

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
