import {
  getSiteMeta,
  INFERYARD_DOWNLOAD_URL,
  INFERYARD_REPO_URL,
  SITE_SOCIAL_LINKS,
} from "@/lib/site";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";
import { localizeToolDetail, localizeToolListItem } from "@/modules/i18n/catalog";

import { normalizeSiteUrl } from "./constants";
import type {
  AgentBenchmarkRecord,
  AgentSiteSnapshot,
  AgentToolDetailRecord,
} from "./types";

export function toAgentBenchmarkRecord(entry: OfficialBenchmarkEntry): AgentBenchmarkRecord {
  return {
    id: entry.id,
    artifactId: entry.artifact_id,
    modelTitle: entry.model_title,
    quantization: entry.quantization,
    modelPublisher: entry.model_publisher,
    hardwareLabel: entry.hardware_label,
    engine: entry.engine,
    backend: entry.backend,
    suite: entry.suite,
    reasoningMode: entry.reasoning_mode,
    speedMetric: entry.speed_metric,
    speedTps: entry.speed_tps,
    passRate: entry.pass_rate,
    passed: entry.passed,
    total: entry.total,
    peakMemBytes: entry.peak_mem_bytes,
    peakGpuMemBytes: entry.peak_gpu_mem_bytes,
    latencyP50Ms: entry.latency_p50_ms,
    contextSize: entry.context_size,
    measuredAt: entry.measured_at,
    ...(entry.agent_id ? { agentId: entry.agent_id } : {}),
    ...(entry.agent_metrics ? { agentMetrics: entry.agent_metrics } : {}),
  };
}

export function formatIsoDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

export function formatPercent(value: number | null): string {
  if (value === null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function formatTps(value: number | null): string {
  if (value === null) return "—";
  return `${value.toFixed(1)} tok/s`;
}

export function formatGiB(bytes: number | null): string {
  if (bytes === null) return "—";
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

export function renderLlmsTxt(snapshot: AgentSiteSnapshot, siteUrl: string): string {
  const base = normalizeSiteUrl(siteUrl);
  const site = getSiteMeta("en");
  const featuredTools = snapshot.tools
    .filter((tool) => tool.featured)
    .slice(0, 12)
    .map((tool) => localizeToolListItem(tool, "en"));
  const topPosts = snapshot.blogEn.slice(0, 8);

  const lines: string[] = [
    `# ${site.name}`,
    "",
    `> ${site.description}`,
    "",
    `Base URL: ${base}/`,
    "",
    `EvoLocal Lab catalogs ${snapshot.tools.length} verified local/self-hosted AI tools, ${snapshot.benchmarks.length} official InferYard local model benchmark records, ${snapshot.blogEn.length} bilingual technical articles, and ${snapshot.feed.length} curated open-source local AI updates. All public pages support \`Accept: text/markdown\` content negotiation.`,
    "",
    "## Core Sections",
    `- [Home (EN)](${base}/) / [首页 (ZH)](${base}/zh): Overview of EvoLocal Lab, InferYard, and local hardware trade-offs`,
    `- [Verified Local AI Tool Directory](${base}/directory) / [中文工具目录](${base}/zh/directory): ${snapshot.tools.length} verified tools across inference, chat, RAG, coding, image, audio, models, and learning resources`,
    `- [InferYard Local Model Benchmarks](${base}/benchmarks) / [实测榜单](${base}/zh/benchmarks): Real-world local LLM pass rate, throughput, latency, and VRAM usage across hardware`,
    `- [Pelican SVG Benchmark Gallery](${base}/benchmarks/pelican) / [鹈鹕 SVG 视觉测试](${base}/zh/benchmarks/pelican): Visual reasoning SVG generation outputs from local models`,
    `- [Technical Blog](${base}/blog) / [技术博客](${base}/zh/blog): Deep dives on local AI hardware math, quantization, and inference engineering`,
    `- [Curated Local AI Feed](${base}/feed) / [最新动态](${base}/zh/feed): Whitelisted open-source releases, papers, and ecosystem news`,
    `- [About & Verification Policy](${base}/about) / [关于与收录口径](${base}/zh/about): Local-only scope, verification boundary, and community principles`,
    "",
    "## Agent Discovery & APIs",
    `- [Full Site Digest (llms-full.txt)](${base}/llms-full.txt): Single-file knowledge corpus with all tools, benchmarks, blog summaries, and latest feed items`,
    `- [Search for Agents](${base}/.well-known/search?q=ollama): Keyword and natural-language site search returning Markdown`,
    `- [Streamable HTTP MCP Server](${base}/mcp) ([Server Card](${base}/mcp/server-card)): Read-only MCP tools (\`search_evolocal\`, \`list_local_ai_tools\`, \`get_tool_detail\`, \`list_benchmarks\`, \`list_latest_feed\`)`,
    `- [AI Catalog / ARD Manifest](${base}/.well-known/ai-catalog.json): Machine-readable capability registry (spec v0.9)`,
    `- [Agent Skills Discovery Index](${base}/.well-known/agent-skills/index.json): Task-oriented SKILL.md guides with SHA-256 digests`,
    `- [API Catalog (RFC 9727)](${base}/.well-known/api-catalog) & [OpenAPI 3.1 Spec](${base}/openapi.json): Public JSON snapshot schemas`,
    `- [JSON Snapshots](${base}/data/meta.json): \`/data/tools.json\`, \`/data/tools-full.json\`, \`/data/benchmarks.json\`, \`/data/blog.json\`, \`/data/blog.zh.json\`, \`/data/feed.json\``,
    `- [RSS Feeds](${base}/feed.xml): \`/feed.xml\`, \`/blog/feed.xml\`, \`/zh/feed.xml\`, \`/zh/blog/feed.xml\``,
    "",
  ];

  if (featuredTools.length > 0) {
    lines.push("## Featured Local AI Tools");
    for (const tool of featuredTools) {
      lines.push(
        `- [${tool.name}](${base}/tools/${tool.slug}): ${tool.tagline} (${tool.category}, ${tool.hardware}, ${tool.license})`,
      );
    }
    lines.push("");
  }

  if (topPosts.length > 0) {
    lines.push("## Technical Articles");
    for (const post of topPosts) {
      lines.push(`- [${post.title}](${base}/blog/${post.slug}): ${post.summary}`);
    }
    lines.push("");
  }

  lines.push("## InferYard Ecosystem");
  lines.push(`- [InferYard Repository](${INFERYARD_REPO_URL}): Local LLM benchmarking CLI and Studio`);
  lines.push(`- [InferYard Latest Release](${INFERYARD_DOWNLOAD_URL}): Download Studio and CLI binaries`);
  lines.push("");

  lines.push("## Community & Social Channels");
  for (const item of SITE_SOCIAL_LINKS) {
    lines.push(`- [${item.label} (${item.handle})](${item.href})`);
  }
  lines.push("");

  return lines.join("\n");
}

export function renderLlmsFullTxt(snapshot: AgentSiteSnapshot, siteUrl: string): string {
  const base = normalizeSiteUrl(siteUrl);
  const lines: string[] = [
    "# EvoLocal Lab — Full Knowledge Digest",
    "",
    `> Complete machine-readable overview of EvoLocal Lab (${base}), generated at ${snapshot.generatedAt}.`,
    "",
    `Base URL: ${base}/`,
    "",
    "## Mission & Scope",
    "- Focus strictly on **local and self-hosted AI** tools, models, and hardware benchmarks.",
    "- Verified entries are cross-checked against official websites, repositories, and docs with explicit verification dates.",
    "- InferYard enables reproducible local model evaluations; users may share summary metrics while keeping full reports local.",
    "",
    "## Machine Interfaces",
    `- Search for Agents: \`GET ${base}/.well-known/search?q=<query>\` (returns \`text/markdown\`)`,
    `- MCP Endpoint: \`POST ${base}/mcp\` (Card: \`${base}/mcp/server-card\`)`,
    `- Markdown Negotiation: send \`Accept: text/markdown\` to any public page (\`/\`, \`/directory\`, \`/benchmarks\`, \`/blog\`, \`/feed\`, \`/about\`, \`/tools/<slug>\`, \`/blog/<slug>\`, and \`/zh/*\`)`,
    `- OpenAPI Spec: \`${base}/openapi.json\``,
    `- ARD AI Catalog: \`${base}/.well-known/ai-catalog.json\``,
    `- Agent Skills Index: \`${base}/.well-known/agent-skills/index.json\``,
    "",
    `## Verified Local AI Tools (${snapshot.toolDetails.length})`,
    "",
  ];

  const byCategory = new Map<string, AgentToolDetailRecord[]>();
  for (const raw of snapshot.toolDetails) {
    const tool = localizeToolDetail(raw, "en");
    const bucket = byCategory.get(tool.category) ?? [];
    bucket.push(tool);
    byCategory.set(tool.category, bucket);
  }

  for (const [category, list] of [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`### Category: ${category} (${list.length})`);
    for (const tool of list) {
      const links = [
        `Page: ${base}/tools/${tool.slug}`,
        `Site: ${tool.websiteUrl}`,
        ...(tool.repoUrl ? [`Repo: ${tool.repoUrl}`] : []),
      ].join(" | ");
      lines.push(
        `- **${tool.name}** (\`${tool.slug}\`): ${tool.tagline} — ${tool.summary} [Platforms: ${tool.platforms.join(", ")}; Hardware: ${tool.hardware}; Pricing: ${tool.pricing}; License: ${tool.license}; Verified: ${formatIsoDate(tool.verifiedAt)}] (${links})`,
      );
    }
    lines.push("");
  }

  if (snapshot.benchmarks.length > 0) {
    lines.push(
      `## InferYard Official Local Model Benchmarks (Top ${Math.min(40, snapshot.benchmarks.length)} of ${snapshot.benchmarks.length})`,
    );
    lines.push("");
    lines.push("| Model | Quant | Hardware | Engine | Suite | Pass Rate | Speed | Peak Mem |");
    lines.push("|---|---|---|---|---|---|---|---|");
    for (const row of snapshot.benchmarks.slice(0, 40)) {
      lines.push(
        `| ${row.modelTitle} | ${row.quantization || "—"} | ${row.hardwareLabel} | ${row.engine} | ${row.suite} | ${formatPercent(row.passRate)} | ${formatTps(row.speedTps)} | ${formatGiB(row.peakGpuMemBytes ?? row.peakMemBytes)} |`,
      );
    }
    lines.push("");
  }

  if (snapshot.blogEn.length > 0) {
    lines.push(`## Technical Blog Articles (${snapshot.blogEn.length})`);
    lines.push("");
    for (const post of snapshot.blogEn) {
      lines.push(`### ${post.title}`);
      lines.push(`- URL: ${base}/blog/${post.slug} (ZH: ${base}/zh/blog/${post.slug})`);
      lines.push(
        `- Published: ${formatIsoDate(post.publishedAt)} | Tags: ${post.tags.join(", ")} | Reading time: ${post.readingMinutes} min`,
      );
      lines.push(`- Summary: ${post.summary}`);
      lines.push("");
    }
  }

  if (snapshot.feed.length > 0) {
    const latest = snapshot.feed.slice(0, 30);
    lines.push(`## Recent Curated Local AI Updates (${latest.length} of ${snapshot.feed.length})`);
    lines.push("");
    for (const item of latest) {
      lines.push(
        `- [${item.title}](${item.url}) (${item.sourceName}, ${item.itemType}, ${formatIsoDate(item.publishedAt)}): ${item.excerpt}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}
