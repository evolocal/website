import type { Root } from "@/components/ui/markdown-ast";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ArticleMarkdown } from "@/components/ui/markdown";
import { visitMdast } from "@/components/ui/mdast-visit";
import { remarkReferences } from "@/components/ui/remark-references";
import { remarkTableLabels } from "@/components/ui/remark-table-labels";

describe("components/ui/mdast-visit", () => {
  it("traverses nested mdast nodes in preorder and filters strictly by type", () => {
    const tree: Root = {
      type: "root",
      children: [
        { type: "heading", depth: 2, children: [{ type: "text", value: "H1" }] },
        {
          type: "blockquote",
          children: [
            {
              type: "paragraph",
              children: [
                { type: "text", value: "first" },
                { type: "strong", children: [{ type: "text", value: "second" }] },
              ],
            },
          ],
        },
        { type: "heading", depth: 3, children: [{ type: "text", value: "H2" }] },
      ],
    };

    const texts: string[] = [];
    visitMdast(tree, "text", (node) => {
      texts.push(node.value);
    });
    expect(texts).toEqual(["H1", "first", "second", "H2"]);

    const depths: number[] = [];
    visitMdast(tree, "heading", (node) => {
      depths.push(node.depth);
    });
    expect(depths).toEqual([2, 3]);
  });
});

describe("remark plugins with visitMdast", () => {
  it("transforms reference blocks, marks reference heading, and linkifies known inline citations only", () => {
    const markdown = [
      "Local inference improves latency [1] while unknown refs [99] remain plain text.",
      "",
      "## References",
      "",
      "[1] llama.cpp: https://github.com/ggml-org/llama.cpp",
    ].join("\n");

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown, locale: "en" }));

    expect(html).toContain('href="#ref-1"');
    expect(html).toContain('class="article-cite"');
    expect(html).toContain("unknown refs [99] remain plain text.");
    expect(html).toContain('class="article-refs-heading"');
    expect(html).toContain('id="ref-1"');
    expect(html).toContain('class="article-refs"');
    expect(html).toContain("github.com/ggml-org/llama.cpp");
  });

  it("annotates table cells with dataLabel via remarkTableLabels and leaves <3-column tables untouched", () => {
    const tree: Root = {
      type: "root",
      children: [
        {
          type: "table",
          children: [
            {
              type: "tableRow",
              children: [
                { type: "tableCell", children: [{ type: "text", value: "Engine" }] },
                { type: "tableCell", children: [{ type: "text", value: "Backend" }] },
                { type: "tableCell", children: [{ type: "text", value: "License" }] },
              ],
            },
            {
              type: "tableRow",
              children: [
                { type: "tableCell", children: [{ type: "text", value: "llama.cpp" }] },
                { type: "tableCell", children: [{ type: "text", value: "Metal" }] },
                { type: "tableCell", children: [{ type: "text", value: "MIT" }] },
              ],
            },
          ],
        },
      ],
    };

    remarkTableLabels()(tree);
    const table = tree.children[0];
    expect(table?.type).toBe("table");
    if (table?.type === "table") {
      expect(table.data?.hProperties?.className).toEqual(["table-compare"]);
      const row = table.children[1];
      expect(row?.children[0]?.data?.hProperties?.dataLabel).toBe("Engine");
      expect(row?.children[1]?.data?.hProperties?.dataLabel).toBe("Backend");
      expect(row?.children[2]?.data?.hProperties?.dataLabel).toBe("License");
    }

    const refTree: Root = {
      type: "root",
      children: [
        { type: "paragraph", children: [{ type: "text", value: "See [1]." }] },
        { type: "paragraph", children: [{ type: "text", value: "[1] Docs: https://example.com" }] },
      ],
    };
    remarkReferences("zh")(refTree);
    expect(refTree.children[1]?.type).toBe("list");
  });
});
