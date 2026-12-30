import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  acceptsMarkdown,
  AGENT_SKILLS_SCHEMA_URL,
  CONTENT_SIGNAL_DIRECTIVE,
  MCP_SERVER_CARD_SCHEMA_URL,
  parseMarkdownRoute,
} from "@/modules/agent-ready/constants";
import {
  buildAiCatalog,
  buildApiCatalog,
  buildMcpServerCard,
  buildOpenApiDocument,
  renderRobotsTxt,
} from "@/modules/agent-ready/discovery";
import { buildOpenApiDocument as buildOpenApiDocumentDirect } from "@/modules/agent-ready/discovery-openapi";
import {
  renderAllPageMarkdownMirrors,
  renderLlmsFullTxt,
  renderLlmsTxt,
} from "@/modules/agent-ready/markdown";
import { buildAgentSkillsBundle } from "@/modules/agent-ready/skills";
import { MCP_TOOLS } from "@/modules/agent-ready/mcp-tools";
import type { AgentSiteSnapshot } from "@/modules/agent-ready/types";

const SITE = "https://evolocal.ai";

const SAMPLE_SNAPSHOT: AgentSiteSnapshot = {
  generatedAt: "2026-12-20T00:00:00.000Z",
  tools: [
    {
      slug: "ollama",
      name: "Ollama",
      tagline: "在本地一键拉取并运行开源大模型",
      category: "inference",
      platforms: ["macos", "windows", "linux", "docker"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      stars: 120000,
      featured: true,
      verifiedAt: "2026-12-01T00:00:00.000Z",
      searchTitle: "ollama local llm",
      searchBody: "gguf inference runtime",
    },
  ],
  toolDetails: [
    {
      slug: "ollama",
      name: "Ollama",
      tagline: "在本地一键拉取并运行开源大模型",
      summary: "封装 llama.cpp 的跨平台本地模型运行时。",
      bestFor: "希望一条命令跑起本地模型的开发者。",
      highlights: ["单命令拉取模型", "兼容 OpenAI API"],
      category: "inference",
      platforms: ["macos", "windows", "linux", "docker"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      hardwareNote: "8GB 内存可跑 7B Q4 模型",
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
      summary: "Estimate real hardware capacity before downloading a GGUF.",
      author: "guoxudong",
      tags: ["VRAM", "KV Cache"],
      publishedAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      readingMinutes: 8,
      searchTitle: "local llm hardware math",
      searchBody: "vram bandwidth kv cache",
      body: "## Memory Bandwidth\n\nTokens per second is bounded by memory bandwidth.",
    },
  ],
  blogZh: [
    {
      slug: "local-ai-hardware-math",
      issueNumber: 1,
      title: "本地大模型硬件算力边界",
      description: "显存与带宽速算。",
      summary: "下载模型前先算清显存与内存带宽上限。",
      author: "guoxudong",
      tags: ["显存", "KV Cache"],
      publishedAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      readingMinutes: 8,
      searchTitle: "本地大模型硬件算力边界",
      searchBody: "显存 带宽 kv cache",
      body: "## 内存带宽\n\n本地解码速度主要受内存带宽限制。",
    },
  ],
  feed: [
    {
      id: 1,
      sourceId: 10,
      url: "https://github.com/ollama/ollama/releases/tag/v0.40.20",
      title: "Ollama v0.40.20",
      titleZh: "Ollama 发布 v0.40.20",
      excerpt: "Faster GGUF quantized inference.",
      summaryZh: "提升 GGUF 量化推理性能。",
      author: null,
      publishedAt: "2026-12-15T00:00:00.000Z",
      itemType: "release",
      score: 9,
      isFeatured: true,
      sourceName: "Ollama",
      sourceTrust: "official",
      searchTitle: "ollama v0.40.20",
      searchBody: "gguf quantized inference",
    },
  ],
  benchmarks: [
    {
      id: "qwen3-8b|0|zh-core|llama.cpp|metal|off",
      artifactId: "qwen3-8b-q4_k_m",
      modelTitle: "Qwen3 8B",
      quantization: "Q4_K_M",
      modelPublisher: "Qwen",
      hardwareLabel: "Apple M4 Max 128GB",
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

describe("AgentReady discovery specs", () => {
  it("renders RFC 9309 robots.txt with Content-Signal, AI bot rules, Sitemap, and Agentmap", () => {
    const robots = renderRobotsTxt(SITE);
    expect(robots).toContain(`Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`);
    expect(robots).toContain("User-agent: OAI-SearchBot");
    expect(robots).toContain("User-agent: Claude-SearchBot");
    expect(robots).toContain("User-agent: GPTBot");
    expect(robots).toContain("User-agent: ClaudeBot");
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Sitemap: https://evolocal.ai/sitemap.xml");
    expect(robots).toContain("Agentmap: https://evolocal.ai/.well-known/ai-catalog.json");

    const preview = renderRobotsTxt(SITE, true);
    expect(preview).toBe("User-Agent: *\nDisallow: /\n");
  });

  it("builds valid RFC 9727 API catalog, SEP-2127 MCP server card, ARD AI catalog, and OpenAPI 3.1", () => {
    const apiCatalog = buildApiCatalog(SITE);
    expect(apiCatalog.linkset.length).toBeGreaterThanOrEqual(4);
    expect(apiCatalog.linkset[0]?.anchor).toBe("https://evolocal.ai/mcp");

    const card = buildMcpServerCard(SITE);
    expect(card.$schema).toBe(MCP_SERVER_CARD_SCHEMA_URL);
    expect(card.name).toMatch(/^[a-z0-9.-]+\/[a-z0-9-]+$/);
    expect(card.description.length).toBeLessThanOrEqual(100);
    expect(card.remotes).toEqual([{ type: "streamable-http", url: "https://evolocal.ai/mcp" }]);
    expect("tools" in card).toBe(false);

    const aiCatalog = buildAiCatalog(SITE);
    expect(aiCatalog.specVersion).toBe("0.9");
    expect(aiCatalog.host.identifier).toBe("evolocal.ai");
    expect(aiCatalog.entries.length).toBeGreaterThanOrEqual(4);
    for (const entry of aiCatalog.entries) {
      expect(entry.identifier).toMatch(/^urn:air:evolocal\.ai:[a-z0-9/-]+(:[a-z0-9-]+)?$/);
      expect(entry.url).toMatch(/^https:\/\/evolocal\.ai\//);
      expect("data" in entry).toBe(false);
      expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
      expect(entry.representativeQueries.length).toBeLessThanOrEqual(5);
    }
    expect(
      aiCatalog.entries.some(
        (entry) =>
          entry.type === "application/mcp-server-card+json" &&
          entry.url === "https://evolocal.ai/mcp/server-card",
      ),
    ).toBe(true);

    const openapi = buildOpenApiDocument(SITE);
    expect(buildOpenApiDocument).toBe(buildOpenApiDocumentDirect);
    expect(openapi).toEqual(buildOpenApiDocumentDirect(SITE));
    expect(openapi.openapi).toBe("3.1.0");
    expect(openapi.paths["/.well-known/search"].get.operationId).toBe("searchSiteForAgents");
    expect(openapi.paths["/mcp"].post.operationId).toBe("invokeMcpEndpoint");
    expect(Object.keys(openapi.paths)).toEqual([
      "/.well-known/search",
      "/mcp",
      "/data/tools.json",
      "/data/tools-full.json",
      "/data/benchmarks.json",
      "/data/blog.json",
      "/data/blog.zh.json",
      "/data/feed.json",
      "/data/meta.json",
      "/llms.txt",
      "/llms-full.txt",
    ]);
  });

  it("builds Agent Skills v0.2.0 index with exact SHA-256 digests", () => {
    const bundle = buildAgentSkillsBundle(SITE);
    expect(bundle.index.$schema).toBe(AGENT_SKILLS_SCHEMA_URL);
    expect(bundle.index.skills.length).toBe(4);

    const submitSkill = bundle.artifacts.find((a) => a.name === "benchmark-and-submit-model");
    expect(submitSkill?.name).toBe("benchmark-and-submit-model");
    expect(submitSkill?.content).toContain("https://updates.evolocal.ai/install.sh");
    expect(submitSkill?.content).toContain("inferyard update");
    expect(submitSkill?.content).toContain("inferyard submit --run");
    expect(submitSkill?.content).toContain("launch_config");
    expect(submitSkill?.content).toContain("--endpoint http://127.0.0.1:<port>");
    expect(submitSkill?.content).not.toContain("--endpoint http://127.0.0.1:<port>/v1");
    expect(submitSkill?.content).toContain("inferyard agent-bench run");
    expect(submitSkill?.content).toContain("built-in drivers: `dima`, `codex`");
    expect(submitSkill?.content).toContain("example external extensions: `pi`, `dsh`");

    const compareSkill = bundle.artifacts.find((a) => a.name === "compare-local-benchmarks");
    expect(compareSkill?.name).toBe("compare-local-benchmarks");
    expect(compareSkill?.content).toContain("optional filters `query`");
    expect(compareSkill?.content).not.toContain("optional filters `q`");
    const listBenchmarksTool = MCP_TOOLS.find((tool) => tool.name === "list_benchmarks");
    expect(Object.keys(listBenchmarksTool?.inputSchema.properties ?? {})).toContain("query");
    expect(Object.keys(listBenchmarksTool?.inputSchema.properties ?? {})).not.toContain("q");

    for (const artifact of bundle.artifacts) {
      expect(artifact.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      const expected = `sha256:${createHash("sha256").update(artifact.content, "utf8").digest("hex")}`;
      expect(artifact.digest).toBe(expected);
    }
  });

  it("parses Accept header quality values and Markdown routes safely", () => {
    expect(acceptsMarkdown("text/markdown")).toBe(true);
    expect(acceptsMarkdown("text/markdown, text/html;q=0.9")).toBe(true);
    expect(acceptsMarkdown("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")).toBe(false);
    expect(acceptsMarkdown("text/html;q=1.0, text/markdown;q=0.5")).toBe(false);
    expect(acceptsMarkdown("text/markdown;q=0")).toBe(false);
    expect(acceptsMarkdown(null)).toBe(false);

    expect(parseMarkdownRoute("/")).toEqual({
      locale: "en",
      canonicalPath: "/",
      assetPath: "/md/index.md",
      kind: "home",
    });
    expect(parseMarkdownRoute("/zh/tools/ollama")).toEqual({
      locale: "zh",
      canonicalPath: "/zh/tools/ollama",
      assetPath: "/md/zh/tools/ollama.md",
      kind: "tool-detail",
      slug: "ollama",
    });
    expect(parseMarkdownRoute("/directory.md")?.assetPath).toBe("/md/directory.md");
    expect(parseMarkdownRoute("/benchmarks/submissions")).toEqual({
      locale: "en",
      canonicalPath: "/benchmarks/submissions",
      assetPath: "/md/benchmarks/submissions.md",
      kind: "benchmarks-submissions",
    });
    expect(parseMarkdownRoute("/zh/benchmarks/submissions")?.assetPath).toBe(
      "/md/zh/benchmarks/submissions.md",
    );
    expect(parseMarkdownRoute("/blog/feed.xml")).toBeNull();
    expect(parseMarkdownRoute("/zh/blog/feed.xml")).toBeNull();
    expect(parseMarkdownRoute("/feed.xml")).toBeNull();
    expect(parseMarkdownRoute("/blog/feed.xml.md")).toBeNull();
    expect(parseMarkdownRoute("/tools/../../etc/passwd")).toBeNull();
    expect(parseMarkdownRoute("/admin")).toBeNull();
  });

  it("renders llms.txt, llms-full.txt, and bilingual Markdown mirrors with agent frontmatter", () => {
    const llms = renderLlmsTxt(SAMPLE_SNAPSHOT, SITE);
    expect(llms.startsWith("# EvoLocal Lab\n")).toBe(true);
    expect(llms).toContain("Base URL: https://evolocal.ai/");
    expect(llms).toContain("https://evolocal.ai/llms-full.txt");
    expect(llms).toContain("https://evolocal.ai/mcp");

    const llmsFull = renderLlmsFullTxt(SAMPLE_SNAPSHOT, SITE);
    expect(llmsFull).toContain("## Verified Local AI Tools (1)");
    expect(llmsFull).toContain("Qwen3 8B");
    expect(llmsFull).toContain("Local LLM Hardware Math");

    const mirrors = renderAllPageMarkdownMirrors(SAMPLE_SNAPSHOT, SITE);
    const homeEn = mirrors.find((file) => file.relativePath === "md/index.md");
    const toolZh = mirrors.find((file) => file.relativePath === "md/zh/tools/ollama.md");
    const subsEn = mirrors.find((file) => file.relativePath === "md/benchmarks/submissions.md");
    const subsZh = mirrors.find((file) => file.relativePath === "md/zh/benchmarks/submissions.md");
    expect(homeEn?.content).toContain("agent:\n  instructions:");
    expect(homeEn?.content).toContain('endpoint: "https://evolocal.ai/.well-known/search?q={query}"');
    expect(toolZh?.content).toContain("# Ollama");
    expect(toolZh?.content).toContain("封装 llama.cpp");
    expect(subsEn?.content).toContain("/benchmarks/submissions");
    expect(subsZh?.content).toContain("/zh/benchmarks/submissions");
  });
});
