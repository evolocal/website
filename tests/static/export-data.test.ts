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
    topicSlugs: ["inference-engines", "quantization-formats"],
    sourceName: "Ollama",
    sourceTrust: "official",
    searchTitle: "",
    searchBody: "",
  },
];

describe("static SEO & headers renderers", () => {
  it("生成合法的 feed.xml、sitemap.xml、robots.txt 与 Cloudflare _headers", () => {
    const rss = renderStaticFeedXml(
      [...SAMPLE_FEED, { ...SAMPLE_FEED[0]!, id: 3, url: "https://example.com/no-date", publishedAt: null }],
      "https://evolocal.ai",
    );
    expect(rss).toContain("<rss version=\"2.0\"");
    expect(rss).toContain("Ollama 发布 v0.40.20");
    expect(rss).toContain("https://evolocal.ai/feed.xml");
    expect(rss).not.toContain("<pubDate></pubDate>");

    const blogSample: StaticBlogRecord[] = [
      {
        slug: "local-ai-hardware-math",
        issueNumber: 1,
        title: "本地大模型硬件指南",
        description: "从 Hugging Face 看懂显存与带宽。",
        summary: "把本地推理的硬件边界算清楚。",
        author: "guoxudong",
        tags: ["VRAM", "KV Cache"],
        publishedAt: "2026-11-30T07:12:00.000Z",
        updatedAt: "2026-12-01T09:36:00.000Z",
        readingMinutes: 8,
        searchTitle: "",
        searchBody: "",
      },
    ];
    const blogRss = renderStaticBlogFeedXml(blogSample, "https://evolocal.ai");
    expect(blogRss).toContain("https://evolocal.ai/blog/feed.xml");
    expect(blogRss).toContain("https://evolocal.ai/blog/local-ai-hardware-math");

    const sitemap = renderStaticSitemapXml(
      {
        tools: [{ slug: "ollama", updatedAt: new Date("2026-11-01T00:00:00.000Z") }],
        topics: [{ slug: "quantization-formats", updatedAt: new Date("2026-11-10T00:00:00.000Z") }],
        posts: [{ slug: "local-ai-hardware-math", updatedAt: new Date("2026-12-01T09:36:00.000Z") }],
      },
      "https://evolocal.ai",
    );
    expect(sitemap).toContain("https://evolocal.ai/tools/ollama");
    expect(sitemap).toContain("https://evolocal.ai/topics/quantization-formats");
    expect(sitemap).toContain("https://evolocal.ai/blog");
    expect(sitemap).toContain("https://evolocal.ai/blog/local-ai-hardware-math");

    const robots = renderStaticRobotsTxt("https://evolocal.ai");
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Sitemap: https://evolocal.ai/sitemap.xml");

    const previewRobots = renderStaticRobotsTxt("https://evolocal.ai", true);
    expect(previewRobots).toContain("Disallow: /");
    expect(previewRobots).not.toContain("Sitemap:");

    const headers = renderCloudflareHeaders();
    expect(headers).toContain("X-Frame-Options: DENY");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("/blog/feed.xml");
    const globalSection = headers.split("\n\n")[0] ?? "";
    expect(globalSection).not.toContain("X-Robots-Tag:");
    expect(headers).toContain("/admin\n  Cache-Control: no-store, max-age=0\n  X-Robots-Tag: noindex, nofollow");

    const previewHeaders = renderCloudflareHeaders(true);
    expect(previewHeaders.split("\n\n")[0] ?? "").toContain("X-Robots-Tag: noindex, nofollow");
  });
});
