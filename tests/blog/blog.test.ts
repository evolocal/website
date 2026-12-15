import { access } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BlogAuthorPopover } from "@/components/blog/blog-author-popover";
import { TopicMarkdown } from "@/components/ui/markdown";
import { parseMermaidFlowchart } from "@/components/ui/mermaid-diagram";
import { formatSocialHandle, getBlogAuthor } from "@/modules/blog/authors";
import { formatIssueNumber, parseBlogPostSource } from "@/modules/blog/parse";
import { renderBlogRssXml } from "@/modules/blog/rss";
import { matchBlogPosts, readAllBlogPosts, toBlogSummary } from "@/modules/blog/store";
import { searchStaticSite } from "@/modules/static/client-query";
import type { StaticBlogRecord } from "@/modules/static/types";

describe("blog module", () => {
  it("正确读取站点真实博客文章，并确保正文引用的本地配图存在", async () => {
    const posts = await readAllBlogPosts();
    expect(posts.length).toBeGreaterThanOrEqual(1);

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
  });

  it("生成独立博客 RSS 订阅源 /blog/feed.xml", async () => {
    const posts = await readAllBlogPosts();
    const xml = renderBlogRssXml(posts, "https://evolocal.ai");

    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain("https://evolocal.ai/blog/feed.xml");
    expect(xml).toContain("https://evolocal.ai/blog/local-ai-hardware-math");
    expect(xml).toContain("<dc:creator>guoxudong</dc:creator>");
    expect(xml).toContain("<category>KV Cache</category>");
  });

  it("在动态与静态搜索中均能检索到博客文章", async () => {
    const posts = await readAllBlogPosts();
    const summaries = posts.map(toBlogSummary);

    const dynamicHits = matchBlogPosts(summaries, "KV Cache");
    expect(dynamicHits.some((item) => item.slug === "local-ai-hardware-math")).toBe(true);

    const staticRecords: StaticBlogRecord[] = summaries.map((post) => ({
      ...post,
      publishedAt: post.publishedAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    }));
    const staticResult = searchStaticSite(
      { tools: [], posts: staticRecords, feed: [] },
      { q: "显存", page: 1 },
    );
    expect(staticResult).not.toHaveProperty("topics");
    expect(staticResult.posts.some((item) => item.slug === "local-ai-hardware-math")).toBe(true);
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

  it("渲染文章正文时自动拆分参考链接列表、生成行内角标与配图图注", async () => {
    const posts = await readAllBlogPosts();
    const post = posts.find((item) => item.slug === "local-ai-hardware-math")!;
    const html = renderToStaticMarkup(
      createElement(TopicMarkdown, {
        markdown: post.body,
        assetBasePath: `/blog/${post.slug}`,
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
      createElement(TopicMarkdown, {
        markdown: post2.body,
        assetBasePath: `/blog/${post2.slug}`,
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
      createElement(TopicMarkdown, {
        markdown: post3.body,
        assetBasePath: `/blog/${post3.slug}`,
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
    expect(html3).toContain('href="/tools/llama-cpp"');
    expect(html3).not.toContain('node="[object Object]"');

    const post4 = posts.find((item) => item.slug === "local-ai-agent-runtime-params")!;
    const html4 = renderToStaticMarkup(
      createElement(TopicMarkdown, {
        markdown: post4.body,
        assetBasePath: `/blog/${post4.slug}`,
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
    expect(html4).toContain('href="/blog/local-ai-hardware-math"');
    expect(html4).toContain('href="/blog/local-ai-formats-quantization"');
    expect(html4).toContain('href="/blog/local-ai-engines-openai-api"');
    expect(html4).not.toContain('node="[object Object]"');
  });

  it("维护并渲染博客作者 hover 弹窗及 GitHub、X 账号链接", async () => {
    const posts = await readAllBlogPosts();
    for (const post of posts) {
      const author = getBlogAuthor(post.author);
      expect(author).not.toBeNull();
    }

    const author = getBlogAuthor("guoxudong")!;
    expect(author.bio).toBe("OSS engineer｜Developer Advocate，关注本地 AI、开源基础设施与开源实践");
    expect(author.github).toBe("https://github.com/sunny0826");
    expect(author.x).toBe("https://x.com/guoxudong_");
    expect(formatSocialHandle(author.github!)).toBe("@sunny0826");
    expect(formatSocialHandle(author.x!)).toBe("@guoxudong_");

    const html = renderToStaticMarkup(createElement(BlogAuthorPopover, { author }));
    expect(html).toContain('class="blog-author-pop__trigger"');
    expect(html).toContain('href="https://github.com/sunny0826"');
    expect(html).toContain("@sunny0826");
    expect(html).toContain('href="https://x.com/guoxudong_"');
    expect(html).toContain("@guoxudong_");
    expect(html).toContain(author.bio);
  });
});
