import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ArticleMarkdown } from "@/components/ui/markdown";
import { extractHeadings } from "@/modules/content/markdown";

describe("文章 Markdown 渲染与标题大纲提取", () => {
  it("提取二级与三级标题生成与渲染锚点一致的大纲", () => {
    const headings = extractHeadings("## [方案对比](https://example.com)\n\n### **常规三列表**\n");
    expect(headings).toEqual([
      { level: 2, text: "方案对比", id: "h-1" },
      { level: 3, text: "常规三列表", id: "h-2" },
    ]);
  });

  it("按列数区分常规对比表与 6 列以上宽表，且链接不透传 node 属性", () => {
    const markdown = [
      "## 方案对比",
      "",
      "### 常规三列表",
      "",
      "| 维度 | LM Studio | Ollama |",
      "| --- | --- | --- |",
      "| 上手方式 | 图形界面 | 命令行 |",
      "",
      "### 七列宽表",
      "",
      "| 方案 | 定位 | 硬件 | 格式 | 负载 | 门槛 | 许可证 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| [llama.cpp](https://github.com/ggml-org/llama.cpp) | 推理库 | 全平台 | GGUF | 单机 | 需编译 | MIT |",
    ].join("\n");

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown }));

    expect(html).toContain('<h2 id="h-1">方案对比</h2>');
    expect(html).toContain('<h3 id="h-2">常规三列表</h3>');
    expect(html).toContain('<table class="table-compare">');
    expect(html).toContain('<table class="table-compare table-wide">');
    expect(html).not.toContain('node="[object Object]"');
  });

  it("忽略围栏代码块内的伪标题并与 ArticleMarkdown 锚点编号完全同步", () => {
    const markdown = [
      "## 01 Setup",
      "",
      "```bash",
      "## Start llama-server on GPU",
      "### Optional KV cache flags",
      "llama-server -m model.gguf -c 32768",
      "```",
      "",
      "   ~~~python",
      "## Python comment heading",
      "### Still inside tilde fence",
      "   ~~~",
      "",
      "````markdown",
      "```bash",
      "## Nested fence comment must stay skipped",
      "```",
      "````",
      "",
      "```inline```",
      "",
      "## 02 Benchmarks",
      "",
      "### Throughput Table",
    ].join("\r\n");

    const toc = extractHeadings(markdown);
    expect(toc).toEqual([
      { level: 2, text: "01 Setup", id: "h-1" },
      { level: 2, text: "02 Benchmarks", id: "h-2" },
      { level: 3, text: "Throughput Table", id: "h-3" },
    ]);

    const html = renderToStaticMarkup(createElement(ArticleMarkdown, { markdown }));
    expect(html).toContain('<h2 id="h-1">01 Setup</h2>');
    expect(html).toContain('<h2 id="h-2">02 Benchmarks</h2>');
    expect(html).toContain('<h3 id="h-3">Throughput Table</h3>');
    expect(html).not.toContain('id="h-4"');
  });
});
