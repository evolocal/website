import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ArticleMarkdown, sanitizeMarkdownUrl } from "@/components/ui/markdown";
import { parseMarkdown } from "@/components/ui/markdown-parse";
import { readAllBlogPosts } from "@/modules/blog/store";

describe("zero-dependency Markdown parser and ArticleMarkdown renderer", () => {
  it("renders headings, thematic breaks, blockquotes, lists, task lists, and code blocks accurately", () => {
    const markdown = [
      "# Main Heading ##",
      "",
      "Setext Subheading",
      "---",
      "",
      "***",
      "",
      "> Outer quote",
      "> > Nested quote with **bold** and *italic*",
      "",
      "3. Third item",
      "4. Fourth item",
      "",
      "- [x] Completed task",
      "- [ ] Pending task",
      "  - Nested bullet",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "    indented()",
    ].join("\n");

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown, locale: "en" }));

    expect(html).toContain('<h1 id="h-1">Main Heading</h1>');
    expect(html).toContain('<h2 id="h-2">Setext Subheading</h2>');
    expect(html).toContain("<hr/>");
    expect(html).toContain("<blockquote><p>Outer quote</p><blockquote><p>Nested quote with <strong>bold</strong> and <em>italic</em></p></blockquote></blockquote>");
    expect(html).toContain('<ol start="3"><li>Third item</li><li>Fourth item</li></ol>');
    expect(html).toContain('<input type="checkbox" disabled="" readOnly="" checked=""/> Completed task');
    expect(html).toContain('<input type="checkbox" disabled="" readOnly=""/> Pending task');
    expect(html).toContain("<ul><li>Nested bullet</li></ul>");
    expect(html).toContain('<code class="language-ts">const x = 1;\n</code>');
    expect(html).toContain("<code>indented()\n</code>");
  });

  it("renders inline code, escapes, entities, emphasis, intraword underscores, strikethrough, links, and autolinks", () => {
    const markdown = [
      "Tokens `Q4_K_M`, `` `nested` ``, plain Q4_K_M and finish_reason stay literal.",
      "",
      "Styles: *em*, **strong**, ***both***, ~~removed~~, \\*escaped\\*, &mdash;.",
      "",
      "Links: [wiki](https://en.wikipedia.org/wiki/Foo_(bar) \"Wiki Title\"), [ref][r1], <https://evolocal.ai>, https://example.com/a(b).",
      "",
      "Line one  ",
      "Line two\\",
      "Line three",
      "",
      "[r1]: https://github.com/ggml-org/llama.cpp \"llama\"",
    ].join("\n");

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown, locale: "en" }));

    expect(html).toContain("<code>Q4_K_M</code>");
    expect(html).toContain("<code>`nested`</code>");
    expect(html).toContain("plain Q4_K_M and finish_reason stay literal.");
    expect(html).not.toContain("<em>K</em>");
    expect(html).toContain("<em>em</em>");
    expect(html).toContain("<strong>strong</strong>");
    expect(html).toContain("<em><strong>both</strong></em>");
    expect(html).toContain("<del>removed</del>");
    expect(html).toContain("*escaped*, —.");
    expect(html).toContain('href="https://en.wikipedia.org/wiki/Foo_(bar)"');
    expect(html).toContain('title="Wiki Title"');
    expect(html).toContain('href="https://github.com/ggml-org/llama.cpp"');
    expect(html).toContain('title="llama"');
    expect(html).toContain('href="https://evolocal.ai"');
    expect(html).toContain('href="https://example.com/a(b)"');
    expect(html).toContain("Line one<br/>Line two<br/>Line three");
  });

  it("parses GFM tables with alignment, escaped pipes, and remarkTableLabels attributes", () => {
    const markdown = [
      "| Left | Center | Right |",
      "| :--- | :---: | ---: |",
      "| `a \\| b` | mid | 42 |",
    ].join("\n");

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown, locale: "en" }));

    expect(html).toContain('<table class="table-compare">');
    expect(html).toContain('<th style="text-align:left">Left</th>');
    expect(html).toContain('<th style="text-align:center">Center</th>');
    expect(html).toContain('<th style="text-align:right">Right</th>');
    expect(html).toContain('<td data-label="Left" style="text-align:left"><span><code>a | b</code></span></td>');
    expect(html).toContain('<td data-label="Right" style="text-align:right"><span>42</span></td>');
  });

  it("renders standalone image paragraphs as ArticleFigure, inline images as ZoomableImage, and mermaid fences as MermaidDiagram", () => {
    const markdown = [
      "![Architecture diagram](./diagram.png \"Fig 1\")",
      "",
      "Inline badge ![icon](badge.png) inside text.",
      "",
      "```mermaid",
      "flowchart LR",
      '    A["Input"] --> B["Output"]',
      "```",
    ].join("\n");

    const html = renderToStaticMarkup(
      createElement(ArticleMarkdown, { markdown, assetBasePath: "/blog/demo", locale: "en" }),
    );

    expect(html).toContain('<figure class="article-figure">');
    expect(html).toContain('src="/blog/demo/diagram.png"');
    expect(html).toContain('<figcaption class="article-figure__caption">Architecture diagram</figcaption>');
    expect(html).toContain('class="article-inline-trigger"');
    expect(html).toContain('src="/blog/demo/badge.png"');
    expect(html).toContain('class="article-diagram"');
  });

  it("localizes internal links, preserves same-tab anchors, adds sr-only to external links, and neutralizes XSS URLs and raw HTML", () => {
    expect(sanitizeMarkdownUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeMarkdownUrl("JAVASCRIPT:alert(1)")).toBe("");
    expect(sanitizeMarkdownUrl("vbscript:msgbox(1)")).toBe("");
    expect(sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>")).toBe("");
    expect(sanitizeMarkdownUrl("https://evolocal.ai/tools")).toBe("https://evolocal.ai/tools");
    expect(sanitizeMarkdownUrl("/tools/llama-cpp")).toBe("/tools/llama-cpp");
    expect(sanitizeMarkdownUrl("#ref-1")).toBe("#ref-1");
    expect(sanitizeMarkdownUrl("mailto:team@evolocal.ai")).toBe("mailto:team@evolocal.ai");

    const markdown = [
      "[Internal](/tools/llama-cpp) and [Anchor](#h-1) and [External](https://example.com)",
      "",
      "[Evil](javascript:alert(1)) and ![BadImg](javascript:alert(2))",
      "",
      "<script>alert('xss')</script>",
      "",
      "Safe <b>inline</b> text.",
    ].join("\n");

    const htmlZh = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown, locale: "zh" }));

    expect(htmlZh).toContain('href="/zh/tools/llama-cpp"');
    expect(htmlZh).toContain('<a href="#h-1">Anchor</a>');
    expect(htmlZh).toContain('href="https://example.com" target="_blank" rel="noopener noreferrer"');
    expect(htmlZh).toContain('class="sr-only"');
    expect(htmlZh).not.toContain("javascript:");
    expect(htmlZh).not.toContain("<script>");
    expect(htmlZh).not.toContain("<b>inline</b>");
    expect(htmlZh).toContain("Evil");
    expect(htmlZh).toContain("Safe inline text.");

    const tree = parseMarkdown(markdown);
    expect(tree.type).toBe("root");
  });

  it("supports GFM footnotes, single-tilde strikethrough, bare email autolinks, and zero-indexed ordered lists", () => {
    const markdown = [
      "Offline mode[^1] uses ~old~ and ~~legacy~~ syntax, reach docs@example.org.",
      "",
      "技术支持（team_docs@example.org）与 _italic_mail@example.org_ 以及 中文team_docs@example.org。",
      "",
      "Approx ~40.5 GiB or 5 ~ 8 bit stays literal.",
      "",
      "0. Zero",
      "1. One",
      "",
      "[^1]: Offline footnote body",
    ].join("\n");

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown, locale: "en" }));

    expect(html).toContain('href="#user-content-fn-1"');
    expect(html).toContain('id="user-content-fnref-1"');
    expect(html).toContain('data-footnotes=""');
    expect(html).toContain('id="user-content-fn-1"');
    expect(html).toContain("Offline footnote body");
    expect(html).toContain('href="#user-content-fnref-1"');
    expect(html).not.toContain('href="Offline"');
    expect(html).toContain("<del>old</del>");
    expect(html).toContain("<del>legacy</del>");
    expect(html).toContain("Approx ~40.5 GiB or 5 ~ 8 bit stays literal.");
    expect(html).toContain('href="mailto:docs@example.org"');
    expect(html).toContain('href="mailto:team_docs@example.org"');
    expect(html).toContain('<em><a href="mailto:italic_mail@example.org"');
    expect(html).not.toContain("中文team_docs</a>");
    expect(html).toContain("中文team_docs@example.org");
    expect(html).toContain('<ol start="0">');
  });

  it("renders all real bilingual blog articles cleanly with expected structural elements", async () => {
    for (const locale of ["en", "zh"] as const) {
      const posts = await readAllBlogPosts(locale);
      expect(posts.length).toBeGreaterThanOrEqual(5);
      for (const post of posts) {
        const html = renderToStaticMarkup(
          createElement(ArticleMarkdown, {
            markdown: post.body,
            assetBasePath: `/blog/${post.slug}`,
            locale,
          }),
        );
        expect(html).toContain('<div class="article-body">');
        expect(html).toContain('<h2 id="h-1">');
        expect(html).toContain('class="article-refs"');
        expect(html).not.toContain("javascript:");
      }
    }
  });
});
