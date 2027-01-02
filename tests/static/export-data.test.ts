import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  exportStaticArtifacts,
  exportStaticDataSnapshots,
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
    expect(headers).not.toContain("\n/mcp/server-card\n");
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

  it("strips XML 1.0 control characters and skips invalid dates in RSS and sitemap outputs", () => {
    const feedXml = renderStaticFeedXml(
      [
        {
          ...SAMPLE_FEED[0]!,
          id: 99,
          title: "Bad\u0000Title\u0008Bell\u0007\tKeepTab",
          excerpt: "Excerpt\u000B\u001B[31m\nKeepLF",
          publishedAt: "not-a-valid-date",
        },
        SAMPLE_FEED[0]!,
      ],
      "https://evolocal.ai",
      "en",
    );
    expect(feedXml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(feedXml).toContain("BadTitleBell\tKeepTab");
    expect(feedXml).toContain("Excerpt[31m\nKeepLF");
    expect(feedXml).not.toContain("<pubDate>Invalid Date</pubDate>");
    expect(feedXml).not.toContain("<lastBuildDate>Invalid Date</lastBuildDate>");
    expect(feedXml).toContain("<lastBuildDate>Tue, 01 Dec 2026 10:00:00 GMT</lastBuildDate>");

    const blogXml = renderStaticBlogFeedXml(
      [
        {
          slug: "bad-post",
          issueNumber: 1,
          title: "Blog\u0000Title\u001F",
          description: "Desc",
          summary: "Sum\u000B",
          author: "Author\u0007",
          tags: ["tag\u0008"],
          publishedAt: "invalid-date",
          updatedAt: "invalid-date",
          readingMinutes: 1,
          searchTitle: "",
          searchBody: "",
        },
        {
          slug: "good-post",
          issueNumber: 2,
          title: "Good Post",
          description: "Desc",
          summary: "Valid summary",
          author: "Author",
          tags: ["ai"],
          publishedAt: "2026-06-01T00:00:00.000Z",
          updatedAt: "2026-06-01T00:00:00.000Z",
          readingMinutes: 1,
          searchTitle: "",
          searchBody: "",
        },
      ],
      "https://evolocal.ai",
      "en",
    );
    expect(blogXml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(blogXml).not.toContain("<pubDate>Invalid Date</pubDate>");
    expect(blogXml).not.toContain("<lastBuildDate>Invalid Date</lastBuildDate>");
    expect(blogXml).toContain("<lastBuildDate>Mon, 01 Jun 2026 00:00:00 GMT</lastBuildDate>");

    const sitemap = renderStaticSitemapXml(
      {
        tools: [
          { slug: "tool\u0000clean", updatedAt: new Date("invalid") },
          { slug: "valid-tool", updatedAt: new Date("2026-11-01T00:00:00.000Z") },
        ],
      },
      "https://evolocal.ai",
    );
    expect(sitemap).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(sitemap).toContain("https://evolocal.ai/tools/toolclean");
    expect(sitemap).not.toContain("Invalid Date");
    expect(sitemap).toContain("<lastmod>2026-11-01T00:00:00.000Z</lastmod>");
  });

  it("writes null officialCatalogSha256 when bundle fetch fails and guards unknown facet keys against NaN", async () => {
    const liveSha = "b".repeat(64);
    const tempOut = await mkdtemp(path.join(tmpdir(), "evolocal-static-export-"));
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("catalog-meta.json")) {
        return new Response(JSON.stringify({ sha256: liveSha }), { status: 200 });
      }
      return new Response("Upstream R2 500", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const now = new Date("2026-06-01T00:00:00.000Z");
    const toolRow = {
      slug: "tool-1",
      name: "Tool 1",
      tagline: "Tagline",
      summary: "Summary",
      bestFor: "Best",
      highlights: ["H1"],
      category: "chat",
      platforms: ["macos", "unexpected_os"],
      license: "MIT",
      isOpenSource: true,
      pricing: "unexpected_tier",
      hardware: "unexpected_hw",
      hardwareNote: null,
      websiteUrl: "https://example.com",
      repoUrl: null,
      docsUrl: null,
      stars: 10,
      starsFetchedAt: now,
      featured: false,
      verifiedAt: now,
      updatedAt: now,
      searchTitle: "tool",
      searchBody: "summary",
    };

    let selectCall = 0;
    const fakeDb = {
      select: () => {
        const idx = selectCall++;
        const isToolQuery = idx === 0 || idx === 2;
        const result = isToolQuery ? [toolRow] : [];
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => chain,
          orderBy: async () => result,
        };
        return chain;
      },
    };

    try {
      const res = await exportStaticArtifacts(fakeDb as never, tempOut, "https://evolocal.ai");
      const metaJson = JSON.parse(await readFile(path.join(tempOut, "data", "meta.json"), "utf8"));
      const benchmarksJson = JSON.parse(
        await readFile(path.join(tempOut, "data", "benchmarks.json"), "utf8"),
      );
      const toolsJson = JSON.parse(
        await readFile(path.join(tempOut, "data", "tools.json"), "utf8"),
      );

      expect(res.meta.officialCatalogSha256).toBeNull();
      expect(existsSync(path.join(tempOut, "mcp", "server-card"))).toBe(false);
      expect(existsSync(path.join(tempOut, "md", "benchmarks", "submissions.md"))).toBe(true);
      expect(existsSync(path.join(tempOut, "md", "zh", "benchmarks", "submissions.md"))).toBe(true);
      expect(metaJson.officialCatalogSha256).toBeNull();
      expect(benchmarksJson.benchmarks).toEqual([]);
      expect(benchmarksJson.sha256).toBeNull();

      expect(toolsJson.facets.platforms.macos).toBe(1);
      expect(toolsJson.facets.platforms.unexpected_os).toBeUndefined();
      expect(toolsJson.facets.pricing.unexpected_tier).toBeUndefined();
      expect(toolsJson.facets.hardware.unexpected_hw).toBeUndefined();
      for (const map of [
        toolsJson.facets.platforms,
        toolsJson.facets.pricing,
        toolsJson.facets.hardware,
      ]) {
        for (const count of Object.values(map)) {
          expect(typeof count).toBe("number");
          expect(Number.isFinite(count)).toBe(true);
        }
      }
    } finally {
      await rm(tempOut, { recursive: true, force: true });
    }
  });

  it("writes data/benchmarks.json during data-only dev snapshots without emitting SEO artifacts", async () => {
    const tempOut = await mkdtemp(path.join(tmpdir(), "evolocal-export-dev-"));
    const fakeDb = {
      select: () => {
        const chain = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => chain,
          orderBy: async () => [],
        };
        return chain;
      },
    };

    try {
      await exportStaticDataSnapshots(fakeDb as never, tempOut);
      const benchmarksJson = JSON.parse(
        await readFile(path.join(tempOut, "data", "benchmarks.json"), "utf8"),
      );
      expect(Array.isArray(benchmarksJson.benchmarks)).toBe(true);
      expect(benchmarksJson.benchmarks).toEqual([]);
      expect(benchmarksJson.sha256).toBeNull();
      expect(existsSync(path.join(tempOut, "sitemap.xml"))).toBe(false);
      expect(existsSync(path.join(tempOut, "llms.txt"))).toBe(false);
    } finally {
      await rm(tempOut, { recursive: true, force: true });
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
