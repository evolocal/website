import { describe, expect, it } from "vitest";

import {
  renderCloudflareHeaders,
  renderStaticBlogFeedXml,
  renderStaticFeedXml,
  renderStaticRobotsTxt,
  renderStaticSitemapXml,
} from "@/modules/static/export-data";
import type { StaticBlogRecord, StaticFeedRecord } from "@/modules/static/types";

const SAMPLE_FEED: StaticFeedRecord[] = [
  {
    id: 1,
    sourceId: 10,
    url: "https://example.com/ollama-release",
    title: "Ollama v0.40.20",
    titleZh: "Ollama 发布 v0.40.20，改进量化推理性能",
    excerpt: "Improved GGUF quantization speed.",
    summaryZh: "提升 GGUF 量化推理速度并修复内存问题。",
    author: null,
    publishedAt: "2026-12-01T10:00:00.000Z",
    itemType: "release",
    score: 8,
    isFeatured: false,
    sourceName: "Ollama",
    sourceTrust: "official",
    searchTitle: "",
    searchBody: "",
  },
];

describe("static SEO & headers renderers", () => {
  it("生成合法的双语 feed.xml、sitemap.xml、robots.txt 与 Cloudflare _headers", () => {
    const rssEn = renderStaticFeedXml(
      [...SAMPLE_FEED, { ...SAMPLE_FEED[0]!, id: 3, url: "https://example.com/no-date", publishedAt: null }],
      "https://evolocal.ai",
      "en",
    );
    expect(rssEn).toContain('<rss version="2.0"');
    expect(rssEn).toContain("<language>en-us</language>");
    expect(rssEn).toContain("Ollama v0.40.20");
    expect(rssEn).toContain("https://evolocal.ai/feed.xml");
    expect(rssEn).not.toContain("<pubDate></pubDate>");

    const rssZh = renderStaticFeedXml(SAMPLE_FEED, "https://evolocal.ai", "zh");
    expect(rssZh).toContain("<language>zh-cn</language>");
    expect(rssZh).toContain("Ollama 发布 v0.40.20");
    expect(rssZh).toContain("https://evolocal.ai/zh/feed.xml");

    const blogSample: StaticBlogRecord[] = [
      {
        slug: "local-ai-hardware-math",
        issueNumber: 1,
        title: "Local LLM Hardware Guide",
        description: "Reading VRAM and memory bandwidth from Hugging Face.",
        summary: "Calculate real local inference hardware boundaries.",
        author: "guoxudong",
        tags: ["VRAM", "KV Cache"],
        publishedAt: "2026-11-30T07:12:00.000Z",
        updatedAt: "2026-12-01T09:36:00.000Z",
        readingMinutes: 8,
        searchTitle: "",
        searchBody: "",
      },
    ];
    const blogRssEn = renderStaticBlogFeedXml(blogSample, "https://evolocal.ai", "en");
    expect(blogRssEn).toContain("<language>en-us</language>");
    expect(blogRssEn).toContain("https://evolocal.ai/blog/feed.xml");
    expect(blogRssEn).toContain("https://evolocal.ai/blog/local-ai-hardware-math");

    const blogRssZh = renderStaticBlogFeedXml(blogSample, "https://evolocal.ai", "zh");
    expect(blogRssZh).toContain("<language>zh-cn</language>");
    expect(blogRssZh).toContain("https://evolocal.ai/zh/blog/feed.xml");
    expect(blogRssZh).toContain("https://evolocal.ai/zh/blog/local-ai-hardware-math");

    const sitemap = renderStaticSitemapXml(
      {
        tools: [{ slug: "ollama", updatedAt: new Date("2026-11-01T00:00:00.000Z") }],
        posts: [{ slug: "local-ai-hardware-math", updatedAt: new Date("2026-12-01T09:36:00.000Z") }],
      },
      "https://evolocal.ai",
    );
    expect(sitemap).toContain("https://evolocal.ai/tools/ollama");
    expect(sitemap).toContain("https://evolocal.ai/zh/tools/ollama");
    expect(sitemap).toContain("https://evolocal.ai/benchmarks");
    expect(sitemap).toContain("https://evolocal.ai/zh/benchmarks");
    expect(sitemap).toContain("https://evolocal.ai/benchmarks/pelican");
    expect(sitemap).toContain("https://evolocal.ai/zh/benchmarks/pelican");
    expect(sitemap).toContain('hreflang="zh-CN"');
    expect(sitemap).toContain('hreflang="x-default"');
    expect(sitemap).not.toContain("/topics");
    expect(sitemap).toContain("https://evolocal.ai/blog");
    expect(sitemap).toContain("https://evolocal.ai/blog/local-ai-hardware-math");
    expect(sitemap).toContain("https://evolocal.ai/zh/blog/local-ai-hardware-math");

    const robots = renderStaticRobotsTxt("https://evolocal.ai");
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Disallow: /search");
    expect(robots).toContain("Disallow: /zh/search");
    expect(robots).toContain("Content-Signal: ai-train=yes, search=yes, ai-input=yes");
    expect(robots).toContain("Agentmap: https://evolocal.ai/.well-known/ai-catalog.json");
    expect(robots).toContain("Sitemap: https://evolocal.ai/sitemap.xml");

    const previewRobots = renderStaticRobotsTxt("https://evolocal.ai", true);
    expect(previewRobots).toContain("Disallow: /");
    expect(previewRobots).not.toContain("Sitemap:");

    const headers = renderCloudflareHeaders();
    expect(headers).toContain("X-Frame-Options: DENY");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain('rel="api-catalog"');
    expect(headers).toContain("/.well-known/ai-catalog.json");
    expect(headers).toContain("/.well-known/agent-skills/*/SKILL.md");
    expect(headers).not.toContain("/.well-known/agent-skills/*\n");
    expect(headers).toContain("/mcp/server-card");
    expect(headers).toContain("/llms.txt");
    expect(headers).toContain("/blog/feed.xml");
    expect(headers).toContain("/zh/feed.xml");
    expect(headers).toContain("/zh/blog/feed.xml");
    const globalSection = headers.split("\n\n")[0] ?? "";
    expect(globalSection).not.toContain("X-Robots-Tag:");
    expect(headers).toContain("/admin\n  Cache-Control: no-store, max-age=0\n  X-Robots-Tag: noindex, nofollow");

    const previewHeaders = renderCloudflareHeaders(true);
    expect(previewHeaders.split("\n\n")[0] ?? "").toContain("X-Robots-Tag: noindex, nofollow");
  });
});
