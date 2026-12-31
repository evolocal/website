import type { Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import {
  getSiteMeta,
  INFERYARD_DOWNLOAD_URL,
  INFERYARD_REPO_URL,
  SITE_SOCIAL_LINKS,
} from "@/lib/site";
import { localizeToolDetail, localizeToolListItem } from "@/modules/i18n/catalog";

import { AGENT_SEARCH_META_TAGS, normalizeSiteUrl } from "./constants";
import { renderTrackMirrorFiles } from "./markdown-tracks";
import {
  formatGiB,
  formatIsoDate,
  formatPercent,
  formatTps,
  renderLlmsFullTxt,
  renderLlmsTxt,
  toAgentBenchmarkRecord,
} from "./llms";
import type {
  AgentBlogPostRecord,
  AgentSiteSnapshot,
  AgentToolDetailRecord,
} from "./types";

export { renderLlmsFullTxt, renderLlmsTxt, toAgentBenchmarkRecord };

function renderFrontmatter(params: {
  title: string;
  description: string;
  url: string;
  locale: Locale;
  siteUrl: string;
  updatedAt?: string;
}): string {
  const agent = AGENT_SEARCH_META_TAGS(params.siteUrl);
  const lang = params.locale === "zh" ? "zh-CN" : "en";
  return [
    "---",
    `title: ${JSON.stringify(params.title)}`,
    `description: ${JSON.stringify(params.description)}`,
    `url: ${JSON.stringify(params.url)}`,
    `lang: ${JSON.stringify(lang)}`,
    ...(params.updatedAt ? [`updatedAt: ${JSON.stringify(params.updatedAt)}`] : []),
    "agent:",
    `  instructions: ${JSON.stringify(agent.instructions)}`,
    `  endpoint: ${JSON.stringify(agent.endpoint)}`,
    `  method: ${JSON.stringify(agent.method)}`,
    `  documentation: ${JSON.stringify(agent.documentation)}`,
    "---",
    "",
  ].join("\n");
}

export function renderHomeMarkdown(snapshot: AgentSiteSnapshot, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const site = getSiteMeta(locale);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix || "/"}`;
  const heading = `${site.name} · ${site.title}`;

  const fm = renderFrontmatter({
    title: heading,
    description: site.description,
    url,
    locale,
    siteUrl: base,
    updatedAt: snapshot.generatedAt,
  });

  if (locale === "zh") {
    return `${fm}# ${heading}

${site.description}

## 站点导航

- [工具目录（${snapshot.tools.length} 款已核实工具）](${base}/zh/directory)
- [InferYard 实测榜单（${snapshot.benchmarks.length} 条官方基准）](${base}/zh/benchmarks)
- [鹈鹕 SVG 视觉测试画廊](${base}/zh/benchmarks/pelican)
- [技术博客（${snapshot.blogZh.length} 篇）](${base}/zh/blog)
- [最新动态（${snapshot.feed.length} 条开源进展）](${base}/zh/feed)
- [关于与收录标准](${base}/zh/about)

## InferYard 本地模型测评工具

- 开源仓库：[evolocal/inferyard](${INFERYARD_REPO_URL})
- 下载最新版：[GitHub Releases](${INFERYARD_DOWNLOAD_URL})
- 支持本机多引擎推理实测、硬件推荐与可选匿名摘要分享。

## Agent 与机器接口

- 全站检索（Markdown）：\`GET ${base}/.well-known/search?q=<关键词>\`
- MCP 服务：\`POST ${base}/mcp\`（卡片：\`${base}/mcp/server-card\`）
- 站点目录：\`${base}/llms.txt\` 与 \`${base}/llms-full.txt\`
- 能力清单：\`${base}/.well-known/ai-catalog.json\` 与 \`${base}/.well-known/agent-skills/index.json\`
`;
  }

  return `${fm}# ${heading}

${site.description}

## Sections

- [Verified Tool Directory (${snapshot.tools.length} tools)](${base}/directory)
- [InferYard Benchmarks (${snapshot.benchmarks.length} official runs)](${base}/benchmarks)
- [Pelican SVG Visual Benchmark](${base}/benchmarks/pelican)
- [Technical Blog (${snapshot.blogEn.length} articles)](${base}/blog)
- [Curated Local AI Feed (${snapshot.feed.length} updates)](${base}/feed)
- [About & Verification Policy](${base}/about)

## InferYard Local AI Benchmark Suite

- Repository: [evolocal/inferyard](${INFERYARD_REPO_URL})
- Latest downloads: [GitHub Releases](${INFERYARD_DOWNLOAD_URL})
- Run reproducible local LLM benchmarks across engines and optionally publish summary metrics to EvoLocal Lab.

## Machine & Agent Interfaces

- Search for Agents: \`GET ${base}/.well-known/search?q=<query>\`
- Streamable HTTP MCP: \`POST ${base}/mcp\` (Card: \`${base}/mcp/server-card\`)
- LLM Index: \`${base}/llms.txt\` and \`${base}/llms-full.txt\`
- Discovery Manifests: \`${base}/.well-known/ai-catalog.json\`, \`${base}/.well-known/api-catalog\`, \`${base}/.well-known/agent-skills/index.json\`
`;
}

export function renderDirectoryMarkdown(snapshot: AgentSiteSnapshot, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix}/directory`;
  const title = locale === "zh" ? "本地 AI 工具目录 · EvoLocal Lab" : "Verified Local AI Tool Directory · EvoLocal Lab";
  const description =
    locale === "zh"
      ? `收录 ${snapshot.tools.length} 款可在本地或自托管环境运行的 AI 工具，按分类、平台、算力门槛与开源协议核实。`
      : `Explore ${snapshot.tools.length} verified local and self-hosted AI tools filterable by category, platform, hardware tier, pricing, and license.`;

  const fm = renderFrontmatter({ title, description, url, locale, siteUrl: base, updatedAt: snapshot.generatedAt });
  const rows = snapshot.tools.map((raw) => {
    const tool = localizeToolListItem(raw, locale);
    return `| [${tool.name}](${base}${prefix}/tools/${tool.slug}) | ${tool.category} | ${tool.platforms.join(", ")} | ${tool.hardware} | ${tool.pricing} | ${tool.license} | ${tool.tagline} |`;
  });

  return `${fm}# ${title}

${description}

| Tool | Category | Platforms | Hardware | Pricing | License | Tagline |
|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
}

export function renderToolDetailMarkdown(toolRaw: AgentToolDetailRecord, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const tool = localizeToolDetail(toolRaw, locale);
  const url = `${base}${prefix}/tools/${tool.slug}`;
  const fm = renderFrontmatter({
    title: `${tool.name} · EvoLocal Lab`,
    description: tool.tagline,
    url,
    locale,
    siteUrl: base,
    updatedAt: tool.updatedAt,
  });

  const highlights = tool.highlights.map((item) => `- ${item}`).join("\n");
  const links = [
    `- Website: ${tool.websiteUrl}`,
    ...(tool.repoUrl ? [`- Repository: ${tool.repoUrl}`] : []),
    ...(tool.docsUrl ? [`- Documentation: ${tool.docsUrl}`] : []),
  ].join("\n");

  return `${fm}# ${tool.name}

> ${tool.tagline}

${tool.summary}

## Facts

- **Slug**: \`${tool.slug}\`
- **Category**: ${tool.category}
- **Platforms**: ${tool.platforms.join(", ")}
- **Hardware Tier**: ${tool.hardware}${tool.hardwareNote ? ` (${tool.hardwareNote})` : ""}
- **Pricing**: ${tool.pricing}
- **Open Source**: ${tool.isOpenSource ? "Yes" : "No"} (${tool.license})
- **GitHub Stars**: ${tool.stars ?? "—"}
- **Verified Date**: ${formatIsoDate(tool.verifiedAt)}

## Best For

${tool.bestFor}

## Highlights

${highlights}

## Official Links

${links}
`;
}

export function renderBenchmarksMarkdown(snapshot: AgentSiteSnapshot, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix}/benchmarks`;
  const title =
    locale === "zh"
      ? "InferYard 本地模型实测榜单 · EvoLocal Lab"
      : "InferYard Local Model Benchmarks · EvoLocal Lab";
  const description =
    locale === "zh"
      ? "汇总 InferYard 官方与社区的本地模型实测数据，对比不同硬件与推理引擎下的通过率、吞吐速度与显存占用。"
      : "Compare InferYard official and community local AI model benchmarks across hardware, engines, pass rates, throughput, and peak memory.";

  const fm = renderFrontmatter({ title, description, url, locale, siteUrl: base, updatedAt: snapshot.generatedAt });
  const topRows = snapshot.benchmarks.slice(0, 60);
  const table =
    topRows.length > 0
      ? [
          "| Model | Quant | Hardware | Engine | Backend | Suite | Pass Rate | Speed | Peak Mem | Measured |",
          "|---|---|---|---|---|---|---|---|---|---|",
          ...topRows.map(
            (r) =>
              `| ${r.modelTitle} | ${r.quantization || "—"} | ${r.hardwareLabel} | ${r.engine} | ${r.backend} | ${r.suite} | ${formatPercent(r.passRate)} | ${formatTps(r.speedTps)} | ${formatGiB(r.peakGpuMemBytes ?? r.peakMemBytes)} | ${formatIsoDate(r.measuredAt)} |`,
          ),
        ].join("\n")
      : "Official benchmark entries are loaded dynamically from `https://updates.evolocal.ai/catalog/v1/catalog.bundle.json`.";

  return `${fm}# ${title}

${description}

- Machine snapshot: \`${base}/data/benchmarks.json\`
- InferYard CLI & Studio: ${INFERYARD_REPO_URL}
- Pelican SVG visual test gallery: ${base}${prefix}/benchmarks/pelican

## Official Leaderboard Snapshot (${snapshot.benchmarks.length} total)

${table}
`;
}

export function renderPelicanMarkdown(siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix}/benchmarks/pelican`;
  const pelicanTrack = getBenchmarksHubMessages(locale).tracks.pelican;
  const title =
    locale === "zh" ? "鹈鹕骑车 SVG 视觉测试画廊 · EvoLocal Lab" : "Pelican SVG Visual Benchmark Gallery · EvoLocal Lab";
  const description =
    locale === "zh"
      ? "展示本地大模型在 InferYard 鹈鹕骑车 SVG 生成测试中的实测输出与对比。"
      : "Visual gallery of SVG outputs generated by local AI models on InferYard's pelican-on-a-bicycle benchmark.";

  const fm = renderFrontmatter({ title, description, url, locale, siteUrl: base });
  return `${fm}# ${title}

${description}

- ${pelicanTrack.predictsWorkload}
- Full benchmark leaderboard: ${base}${prefix}/benchmarks
- InferYard repository: ${INFERYARD_REPO_URL}
`;
}

export function renderBlogListMarkdown(snapshot: AgentSiteSnapshot, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const posts = locale === "zh" ? snapshot.blogZh : snapshot.blogEn;
  const url = `${base}${prefix}/blog`;
  const title = locale === "zh" ? "技术博客 · EvoLocal Lab" : "Technical Blog · EvoLocal Lab";
  const description =
    locale === "zh"
      ? "本地 AI 硬件算力边界、量化推理与开源工程深度文章。"
      : "In-depth articles on local AI hardware math, quantization, and open-source inference engineering.";

  const fm = renderFrontmatter({ title, description, url, locale, siteUrl: base, updatedAt: snapshot.generatedAt });
  const list = posts
    .map(
      (post) =>
        `## [${post.title}](${base}${prefix}/blog/${post.slug})\n\n- Published: ${formatIsoDate(post.publishedAt)} | Reading time: ${post.readingMinutes} min | Tags: ${post.tags.join(", ")}\n\n${post.summary}`,
    )
    .join("\n\n");

  return `${fm}# ${title}

${description}

${list}
`;
}

export function renderBlogPostMarkdown(post: AgentBlogPostRecord, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix}/blog/${post.slug}`;
  const fm = renderFrontmatter({
    title: post.title,
    description: post.description || post.summary,
    url,
    locale,
    siteUrl: base,
    updatedAt: post.updatedAt,
  });

  return `${fm}# ${post.title}

> ${post.summary}

- Author: ${post.author}
- Published: ${formatIsoDate(post.publishedAt)}
- Updated: ${formatIsoDate(post.updatedAt)}
- Tags: ${post.tags.join(", ")}

${post.body.trim()}
`;
}

export function renderFeedMarkdown(snapshot: AgentSiteSnapshot, siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix}/feed`;
  const title = locale === "zh" ? "最新动态 · EvoLocal Lab" : "Curated Local AI Feed · EvoLocal Lab";
  const description =
    locale === "zh"
      ? "来自白名单开源来源的本地 AI 版本发布、论文与技术动态。"
      : "Curated releases, research papers, and announcements from whitelisted local AI open-source projects.";

  const fm = renderFrontmatter({ title, description, url, locale, siteUrl: base, updatedAt: snapshot.generatedAt });
  const items = snapshot.feed.slice(0, 60).map((item) => {
    const itemTitle = locale === "zh" && item.titleZh ? item.titleZh : item.title;
    const summary = locale === "zh" && item.summaryZh ? item.summaryZh : item.excerpt;
    return `- **[${itemTitle}](${item.url})** — ${item.sourceName} · \`${item.itemType}\` · ${formatIsoDate(item.publishedAt)}\n  ${summary}`;
  });

  return `${fm}# ${title}

${description}

- RSS Feed: ${base}${prefix}/feed.xml
- JSON Snapshot: ${base}/data/feed.json

## Latest Updates (${items.length} of ${snapshot.feed.length})

${items.join("\n")}
`;
}

export function renderAboutMarkdown(siteUrl: string, locale: Locale): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const url = `${base}${prefix}/about`;
  const title = locale === "zh" ? "关于 EvoLocal Lab" : "About EvoLocal Lab";
  const description =
    locale === "zh"
      ? "EvoLocal Lab 收录标准、核实边界、InferYard 实测说明与社区原则。"
      : "Inclusion criteria, verification boundary, InferYard benchmarking workflow, and open community principles of EvoLocal Lab.";

  const socialList = SITE_SOCIAL_LINKS.map((item) => `- [${item.label} (${item.handle})](${item.href})`).join("\n");

  const fm = renderFrontmatter({ title, description, url, locale, siteUrl: base });
  if (locale === "zh") {
    return `${fm}# 关于 EvoLocal Lab

EvoLocal Lab 是面向中文与英文读者的 Local AI（本地人工智能）垂直社区站点。

## 收录与核实原则

- **只聚焦本地 AI**：仅收录可在本地设备或自托管环境运行的工具与内容，不收纯云端 SaaS 服务。
- **导览而非搬运**：提供结构化说明、参数对比与中文导读，始终保留并链接回官方出处。
- **明确核实边界**：“已核实 + 日期”表示对照官方渠道核对过事实并标明日期。
- **隐私友好的实测分享**：用户可在 [InferYard](${INFERYARD_REPO_URL}) 本地跑完模型评测后，自愿分享测评摘要，完整报告保留在本机。

## 社区与社交媒体

${socialList}
`;
  }

  return `${fm}# About EvoLocal Lab

EvoLocal Lab is a bilingual vertical community focused on running AI models locally and on self-hosted hardware.

## Principles & Verification Boundary

- **Local & Self-Hosted Only**: Every tool listed runs locally or self-hosted; cloud-only services are excluded.
- **Guide, Not Mirror**: Concise structured comparisons and metadata always link back to official websites, repositories, and original articles.
- **Explicit Verification Dates**: Verified status indicates facts were cross-checked against official sources on the recorded date.
- **Reproducible Local Benchmarks**: [InferYard](${INFERYARD_REPO_URL}) runs evaluations locally; users may optionally share summary benchmark metrics while keeping full reports private.

## Community & Social Channels

${socialList}
`;
}

export interface MarkdownMirrorFile {
  relativePath: string;
  content: string;
}

export function renderAllPageMarkdownMirrors(
  snapshot: AgentSiteSnapshot,
  siteUrl: string,
): MarkdownMirrorFile[] {
  const files: MarkdownMirrorFile[] = [];

  for (const locale of ["en", "zh"] as const) {
    const prefix = locale === "zh" ? "md/zh" : "md";
    files.push(
      { relativePath: `${prefix}/index.md`, content: renderHomeMarkdown(snapshot, siteUrl, locale) },
      { relativePath: `${prefix}/directory.md`, content: renderDirectoryMarkdown(snapshot, siteUrl, locale) },
      { relativePath: `${prefix}/benchmarks.md`, content: renderBenchmarksMarkdown(snapshot, siteUrl, locale) },
      ...renderTrackMirrorFiles(snapshot, siteUrl, locale),
      { relativePath: `${prefix}/benchmarks/pelican.md`, content: renderPelicanMarkdown(siteUrl, locale) },
      { relativePath: `${prefix}/blog.md`, content: renderBlogListMarkdown(snapshot, siteUrl, locale) },
      { relativePath: `${prefix}/feed.md`, content: renderFeedMarkdown(snapshot, siteUrl, locale) },
      { relativePath: `${prefix}/about.md`, content: renderAboutMarkdown(siteUrl, locale) },
    );

    for (const tool of snapshot.toolDetails) {
      files.push({
        relativePath: `${prefix}/tools/${tool.slug}.md`,
        content: renderToolDetailMarkdown(tool, siteUrl, locale),
      });
    }

    const posts = locale === "zh" ? snapshot.blogZh : snapshot.blogEn;
    for (const post of posts) {
      files.push({
        relativePath: `${prefix}/blog/${post.slug}.md`,
        content: renderBlogPostMarkdown(post, siteUrl, locale),
      });
    }
  }

  return files;
}
