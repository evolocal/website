import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BlogAuthorPopover } from "@/components/blog/blog-author-popover";
import { ArticleMarkdown } from "@/components/ui/markdown";
import { parseMermaidFlowchart } from "@/components/ui/mermaid-diagram";
import { formatSocialHandle, getBlogAuthor } from "@/modules/blog/authors";
import { formatIssueNumber, parseBlogPostSource } from "@/modules/blog/parse";
import { renderBlogRssXml } from "@/modules/blog/rss";
import { matchBlogPosts, readAllBlogPosts, toBlogSummary } from "@/modules/blog/store";
import { searchStaticSite } from "@/modules/static/client-query";
import type { StaticBlogRecord } from "@/modules/static/types";

describe("blog module", () => {
  it("正确读取站点真实博客文章（中英双语），并确保正文引用的本地配图存在", async () => {
    for (const locale of ["en", "zh"] as const) {
      const posts = await readAllBlogPosts(locale);
      expect(posts.length).toBeGreaterThanOrEqual(4);

      const post = posts.find((item) => item.slug === "local-ai-hardware-math");
      expect(post).toBeDefined();
      expect(post!.issueNumber).toBe(1);
      expect(formatIssueNumber(post!.issueNumber)).toBe("NO.01");
      expect(post!.author).toBe("guoxudong");
      expect(post!.readingMinutes).toBeGreaterThanOrEqual(4);
      expect(post!.tags).toContain("KV Cache");

      const post2 = posts.find((item) => item.slug === "local-ai-formats-quantization");
      expect(post2).toBeDefined();
      expect(post2!.issueNumber).toBe(2);
      expect(formatIssueNumber(post2!.issueNumber)).toBe("NO.02");
      expect(post2!.tags).toContain("GGUF");
      expect(post2!.tags).toContain("MLX");

      const post3 = posts.find((item) => item.slug === "local-ai-engines-openai-api");
      expect(post3).toBeDefined();
      expect(post3!.issueNumber).toBe(3);
      expect(formatIssueNumber(post3!.issueNumber)).toBe("NO.03");
      expect(post3!.tags).toContain("llama.cpp");
      expect(post3!.tags).toContain("OpenAI API");

      const post4 = posts.find((item) => item.slug === "local-ai-agent-runtime-params");
      expect(post4).toBeDefined();
      expect(post4!.issueNumber).toBe(4);
      expect(formatIssueNumber(post4!.issueNumber)).toBe("NO.04");
      expect(post4!.tags).toContain("Agent");
      expect(post4!.tags).toContain("Tool Calling");

      for (const item of posts) {
        const imageRefs = [...item.body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]!);
        for (const relPath of imageRefs) {
          if (/^https?:\/\//.test(relPath)) continue;
          const fullPath = path.join(process.cwd(), "public", "blog", item.slug, relPath);
          await expect(access(fullPath)).resolves.toBeUndefined();
        }
      }
    }
  });

  it("兼容 Hugo front matter 字段并拒绝不合法元数据", () => {
    const parsed = parseBlogPostSource(
      `---
title: "测试文章"
description: "这是一篇用于验证 front matter 解析边界的测试文章摘要。"
authors: ["tester"]
tags: ["LLM", "GGUF"]
date: 2026-12-01T10:00:00+08:00
lastmod: 2026-12-02T10:00:00+08:00
draft: true
---

${"正文内容测试。".repeat(25)}
`,
      "sample-post",
    );
    expect(parsed.slug).toBe("sample-post");
    expect(parsed.author).toBe("tester");
    expect(parsed.draft).toBe(true);
    expect(parsed.updatedAt.toISOString()).toBe(new Date("2026-12-02T10:00:00+08:00").toISOString());

    expect(() =>
      parseBlogPostSource(
        `---
title: "缺少日期"
summary: "这是一篇缺少日期字段的文章摘要内容。"
---

${"正文内容测试。".repeat(25)}
`,
        "broken",
      ),
    ).toThrow(/元数据不合法/);

    // Trailing horizontal whitespace on --- delimiters must not swallow body or let later lines hijack metadata
    const withTrailingSpace = [
      "--- ",
      "title: Real Title",
      "summary: This is the genuine summary of the technical blog post.",
      "date: 2026-06-01",
      "--- \t",
      "",
      "CRITICAL INTRO PARAGRAPH THAT MUST NOT BE LOST.",
      "title: Hijacked Title Inside Body",
      "date: 2020-01-01",
      "",
      "---",
      "",
      "Second section content that is well over one hundred characters long so it passes the minimum length validation cleanly.",
    ].join("\n");
    const parsedTrailing = parseBlogPostSource(withTrailingSpace, "trailing-delim");
    expect(parsedTrailing.title).toBe("Real Title");
    expect(parsedTrailing.publishedAt.toISOString().slice(0, 10)).toBe("2026-06-01");
    expect(parsedTrailing.body).toContain("CRITICAL INTRO PARAGRAPH THAT MUST NOT BE LOST.");

    // Duplicate frontmatter keys must be rejected
    expect(() =>
      parseBlogPostSource(
        `---
title: "First Title"
title: "Duplicate Title"
summary: "This summary is long enough to pass metadata schema checks."
date: 2026-06-01
---

${"A".repeat(120)}
`,
        "dup-key",
      ),
    ).toThrow(/重复字段/);

    // Quoted YAML list items with commas must not be split mid-string
    const parsedQuotedTags = parseBlogPostSource(
      `---
title: "Quoted Tags"
summary: "A sufficiently long summary for frontmatter validation."
date: 2026-06-01
tags: ['local, ai', 'it''s, quoted', "gguf, v2", plain]
---

${"A".repeat(120)}
`,
      "quoted-tags",
    );
    expect(parsedQuotedTags.tags).toEqual(["local, ai", "it's, quoted", "gguf, v2", "plain"]);

    // Unclosed quotes and malformed trailing tokens in YAML list must be rejected
    expect(() =>
      parseBlogPostSource(
        `---
title: "Broken Tags"
summary: "A sufficiently long summary for frontmatter validation."
date: 2026-06-01
tags: ['unclosed, gguf]
---

${"A".repeat(120)}
`,
        "broken-tags",
      ),
    ).toThrow(/引号未闭合/);
    expect(() =>
      parseBlogPostSource(
        `---
title: "Malformed Tags"
summary: "A sufficiently long summary for frontmatter validation."
date: 2026-06-01
tags: ['local' trailing, 'gguf']
---

${"A".repeat(120)}
`,
        "malformed-tags",
      ),
    ).toThrow(/列表语法不合法/);
  });

  it("过滤博客 RSS 中的非法 XML 1.0 控制字符并跳过非法日期", () => {
    const xml = renderBlogRssXml(
      [
        {
          slug: "bad-date",
          title: "Bad\u0000Title\u0008Bell\u0007",
          summary: "Summary\u001B[31m",
          author: "Author\u000C",
          tags: ["tag\u000B"],
          publishedAt: "not-a-valid-date",
        },
        {
          slug: "good-date",
          title: "Good Post",
          summary: "Valid summary",
          author: "Author",
          tags: ["ai"],
          publishedAt: "2026-06-01T00:00:00Z",
        },
      ],
      "https://evolocal.ai",
      "en",
    );
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(xml).toContain("<title>BadTitleBell</title>");
    expect(xml).toContain("<description>Summary[31m</description>");
    expect(xml).toContain("<category>tag</category>");
    expect(xml).not.toContain("<pubDate>Invalid Date</pubDate>");
    expect(xml).not.toContain("<lastBuildDate>Invalid Date</lastBuildDate>");
    expect(xml).toContain("<lastBuildDate>Mon, 01 Jun 2026 00:00:00 GMT</lastBuildDate>");
  });

  it("生成独立博客双语 RSS 订阅源 /blog/feed.xml 与 /zh/blog/feed.xml", async () => {
    const enPosts = await readAllBlogPosts("en");
    const enXml = renderBlogRssXml(enPosts, "https://evolocal.ai", "en");

    expect(enXml).toContain('<rss version="2.0"');
    expect(enXml).toContain("<language>en-us</language>");
    expect(enXml).toContain("https://evolocal.ai/blog/feed.xml");
    expect(enXml).toContain("https://evolocal.ai/blog/local-ai-hardware-math");
    expect(enXml).toContain("<dc:creator>guoxudong</dc:creator>");
    expect(enXml).toContain("<category>KV Cache</category>");

    const zhPosts = await readAllBlogPosts("zh");
    const zhXml = renderBlogRssXml(zhPosts, "https://evolocal.ai", "zh");
    expect(zhXml).toContain("<language>zh-cn</language>");
    expect(zhXml).toContain("https://evolocal.ai/zh/blog/feed.xml");
    expect(zhXml).toContain("https://evolocal.ai/zh/blog/local-ai-hardware-math");
  });

  it("在动态与静态搜索中均能检索到中英文博客文章", async () => {
    const enPosts = await readAllBlogPosts("en");
    const enSummaries = enPosts.map(toBlogSummary);
    const dynamicHits = matchBlogPosts(enSummaries, "KV Cache");
    expect(dynamicHits.some((item) => item.slug === "local-ai-hardware-math")).toBe(true);

    const enStaticRecords: StaticBlogRecord[] = enSummaries.map((post) => ({
      ...post,
      publishedAt: post.publishedAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    }));
    const enStaticResult = searchStaticSite(
      { tools: [], posts: enStaticRecords, feed: [] },
      { q: "VRAM", page: 1 },
    );
    expect(enStaticResult.posts.some((item) => item.slug === "local-ai-hardware-math")).toBe(true);

    const zhPosts = await readAllBlogPosts("zh");
    const zhStaticRecords: StaticBlogRecord[] = zhPosts.map((post) => ({
      ...toBlogSummary(post),
      publishedAt: post.publishedAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    }));
    const zhStaticResult = searchStaticSite(
      { tools: [], posts: zhStaticRecords, feed: [] },
      { q: "显存", page: 1 },
    );
    expect(zhStaticResult).not.toHaveProperty("topics");
    expect(zhStaticResult.posts.some((item) => item.slug === "local-ai-hardware-math")).toBe(true);
  });

  it("解析文章中的 Mermaid flowchart 流程图并在不支持语法时安全降级", () => {
    const chart = parseMermaidFlowchart(`flowchart LR
    Input["输入长 Prompt\\n(系统提示词 + 工具定义 + 代码)"] --> Prefill["1. Prefill（预填充）\\n一次性并行读完所有输入\\n瓶颈：GPU 算力 (TFLOPS)\\n体感：TTFT (首字延迟)"]
    Prefill --> Decode["2. Decode（解码）\\n一个接一个往外蹦字\\n瓶颈：内存带宽 (GB/s)\\n体感：tokens/s (吐字速度)"]
    Decode --> Output["流式输出回复"]`);

    expect(chart).not.toBeNull();
    expect(chart!.direction).toBe("LR");
    expect(chart!.nodes.map((node) => node.id)).toEqual(["Input", "Prefill", "Decode", "Output"]);
    expect(chart!.nodes[1]!.lines).toHaveLength(4);
    expect(chart!.edges).toHaveLength(3);

    expect(parseMermaidFlowchart("sequenceDiagram\nA->>B: hello")).toBeNull();
  });

  it("渲染中英文文章正文时自动拆分参考链接列表、生成行内角标、配图图注并本地化站内链接", async () => {
    for (const locale of ["en", "zh"] as const) {
      const posts = await readAllBlogPosts(locale);
      const prefix = locale === "zh" ? "/zh" : "";

      const post = posts.find((item) => item.slug === "local-ai-hardware-math")!;
      const html = renderToStaticMarkup(
        createElement(ArticleMarkdown, {
          markdown: post.body,
          assetBasePath: `/blog/${post.slug}`,
          locale,
        }),
      );

      expect(html).toContain('class="article-refs-heading"');
      expect(html).toContain('class="article-refs"');
      expect(html).toContain('id="ref-1"');
      expect(html).toContain('id="ref-6"');
      expect(html).toContain('class="article-ref__num">[1]</span>');
      expect(html).toContain('href="#ref-1"');
      expect(html).toContain('class="article-cite"');
      expect(html).toContain('src="/blog/local-ai-hardware-math/hf-gguf-files-annotated.png"');
      expect(html).toContain('class="article-diagram"');
      expect(html).not.toContain('node="[object Object]"');

      const post2 = posts.find((item) => item.slug === "local-ai-formats-quantization")!;
      const html2 = renderToStaticMarkup(
        createElement(ArticleMarkdown, {
          markdown: post2.body,
          assetBasePath: `/blog/${post2.slug}`,
          locale,
        }),
      );

      expect(html2).toContain('class="article-refs-heading"');
      expect(html2).toContain('id="ref-1"');
      expect(html2).toContain('id="ref-6"');
      expect(html2).toContain('class="article-cite"');
      expect(html2).toContain('class="article-pipeline"');
      expect(html2).toContain('class="article-figure__frame article-figure__trigger"');
      expect(html2).toContain('aria-haspopup="dialog"');
      expect(html2).toContain('src="/blog/local-ai-formats-quantization/hf-mlx-files-annotated.png"');
      expect(html2).toContain('src="/blog/local-ai-formats-quantization/hf-mlx-config-annotated.png"');
      expect(html2).toContain('src="/blog/local-ai-formats-quantization/hf-unsloth-gguf-annotated.png"');
      expect(html2).not.toContain('node="[object Object]"');

      const post3 = posts.find((item) => item.slug === "local-ai-engines-openai-api")!;
      const html3 = renderToStaticMarkup(
        createElement(ArticleMarkdown, {
          markdown: post3.body,
          assetBasePath: `/blog/${post3.slug}`,
          locale,
        }),
      );

      expect(html3).toContain('class="article-refs-heading"');
      expect(html3).toContain('id="ref-1"');
      expect(html3).toContain('id="ref-6"');
      expect(html3).toContain('class="article-cite"');
      expect(html3).toContain('class="article-pipeline"');
      expect(html3).toContain('class="article-figure__frame article-figure__trigger"');
      expect(html3).toContain('src="/blog/local-ai-engines-openai-api/gh-llamacpp-server-annotated.png"');
      expect(html3).toContain('src="/blog/local-ai-engines-openai-api/gh-mlxlm-server-annotated.png"');
      expect(html3).toContain('src="/blog/local-ai-engines-openai-api/docs-ollama-openai-annotated.png"');
      expect(html3).toContain(`href="${prefix}/tools/llama-cpp"`);
      expect(html3).not.toContain('node="[object Object]"');

      const post4 = posts.find((item) => item.slug === "local-ai-agent-runtime-params")!;
      const html4 = renderToStaticMarkup(
        createElement(ArticleMarkdown, {
          markdown: post4.body,
          assetBasePath: `/blog/${post4.slug}`,
          locale,
        }),
      );

      expect(html4).toContain('class="article-refs-heading"');
      expect(html4).toContain('id="ref-1"');
      expect(html4).toContain('id="ref-6"');
      expect(html4).toContain('class="article-cite"');
      expect(html4).toContain('class="article-pipeline"');
      expect(html4).toContain('class="article-figure__frame article-figure__trigger"');
      expect(html4).toContain('src="/blog/local-ai-agent-runtime-params/hf-qwen3-generation-config-annotated.png"');
      expect(html4).toContain('src="/blog/local-ai-agent-runtime-params/hf-qwen3-best-practices-annotated.png"');
      expect(html4).toContain('src="/blog/local-ai-agent-runtime-params/gh-llamacpp-fc-annotated.png"');
      expect(html4).toContain(`href="${prefix}/blog/local-ai-hardware-math"`);
      expect(html4).toContain(`href="${prefix}/blog/local-ai-formats-quantization"`);
      expect(html4).toContain(`href="${prefix}/blog/local-ai-engines-openai-api"`);
      expect(html4).not.toContain('node="[object Object]"');
    }
  });

  it("维护并渲染博客作者 hover 弹窗及中英文简介、GitHub 与 X 账号链接", async () => {
    const posts = await readAllBlogPosts("en");
    for (const post of posts) {
      const author = getBlogAuthor(post.author, "en");
      expect(author).not.toBeNull();
    }

    const authorZh = getBlogAuthor("guoxudong", "zh")!;
    expect(authorZh.bio).toBe("OSS engineer｜Developer Advocate，关注本地 AI、开源基础设施与开源实践");

    const authorEn = getBlogAuthor("guoxudong", "en")!;
    expect(authorEn.bio).not.toMatch(/[\u4e00-\u9fff]/);
    expect(authorEn.github).toBe("https://github.com/sunny0826");
    expect(authorEn.x).toBe("https://x.com/guoxudong_");
    expect(formatSocialHandle(authorEn.github!)).toBe("@sunny0826");
    expect(formatSocialHandle(authorEn.x!)).toBe("@guoxudong_");

    const html = renderToStaticMarkup(createElement(BlogAuthorPopover, { author: authorEn, locale: "en" }));
    expect(html).toContain('class="blog-author-pop__trigger"');
    expect(html).toContain('href="https://github.com/sunny0826"');
    expect(html).toContain("@sunny0826");
    expect(html).toContain('href="https://x.com/guoxudong_"');
    expect(html).toContain("@guoxudong_");
    expect(html).toContain(authorEn.bio);
  });

  it("损坏或缺失博客 Markdown 文件时记录结构化 blog_post_parse_failed 日志", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tempRoot = await mkdtemp(path.join(tmpdir(), "blog-store-test-"));
    const tempBlogDir = path.join(tempRoot, "content", "blog");
    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tempRoot);
    try {
      const emptySlugDir = path.join(tempBlogDir, "empty-post");
      await mkdir(emptySlugDir, { recursive: true });
      const emptyPosts = await readAllBlogPosts("en");
      expect(emptyPosts).toEqual([]);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
        level: "warn",
        component: "blog:store",
        event: "blog_post_parse_failed",
        slug: "empty-post",
        error: "missing_markdown_file",
      });

      const corruptDir = path.join(tempBlogDir, "corrupt-post");
      await mkdir(corruptDir, { recursive: true });
      await writeFile(path.join(corruptDir, "index.en.md"), "not valid front matter", "utf8");
      await expect(readAllBlogPosts("en")).rejects.toThrow(/缺少 front matter/);
      expect(errSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(errSpy.mock.calls[0]![0]))).toMatchObject({
        level: "error",
        component: "blog:store",
        event: "blog_post_parse_failed",
        slug: "corrupt-post",
      });
    } finally {
      cwdSpy.mockRestore();
      errSpy.mockRestore();
      warnSpy.mockRestore();
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
