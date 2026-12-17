import { describe, expect, it } from "vitest";

import { scoreBlogRecord } from "@/modules/blog/store";
import { parseQuery } from "@/modules/search/relevance";
import { buildTsquery, queryTokenGroups, tokenize, toSearchField } from "@/modules/search/tokenize";
import { queryStaticTools, scoreStaticRecord, searchStaticSite } from "@/modules/static/client-query";
import type { StaticToolRecord } from "@/modules/static/types";

function tool(overrides: Partial<StaticToolRecord> & Pick<StaticToolRecord, "slug" | "name">): StaticToolRecord {
  return {
    tagline: "",
    category: "inference",
    platforms: ["linux"],
    license: "MIT",
    isOpenSource: true,
    pricing: "open",
    hardware: "gpu",
    stars: 1,
    featured: false,
    verifiedAt: null,
    topicSlugs: [],
    searchTitle: "",
    searchBody: "",
    ...overrides,
  };
}

describe("查询分词分组", () => {
  it("单词查询保持原有前缀匹配", () => {
    expect(buildTsquery("vLLM")).toBe("vllm:*");
    expect(buildTsquery("量化")).toBe("量化:*");
  });

  it("多词查询要求每个片段都命中", () => {
    expect(buildTsquery("ollama 量化")).toBe("ollama:* & 量化:*");
    expect(buildTsquery("vllm 部署")).toBe("vllm:* & 部署:*");
  });

  it("同一中文片段内部仍然按双字 OR", () => {
    expect(buildTsquery("寄居蟹")).toBe("(寄居:* | 居蟹:*)");
    expect(buildTsquery("寄居蟹 ollama")).toBe("(寄居:* | 居蟹:*) & ollama:*");
  });

  it("索引字段切分与查询分组互不影响", () => {
    expect(toSearchField("vLLM 推理引擎")).toBe("vllm 推理 理引 引擎");
    expect(tokenize("vLLM 推理引擎")).toEqual(["vllm", "推理", "理引", "引擎"]);
    expect(queryTokenGroups("vLLM 推理引擎")).toEqual([["vllm"], ["推理", "理引", "引擎"]]);
  });

  it("parseQuery 保留归一化原词与分组", () => {
    const parsed = parseQuery("  vLLM  部署 ");
    expect(parsed).not.toBeNull();
    expect(parsed?.raw).toBe("vllm 部署");
    expect(parsed?.tokens).toEqual(["vllm", "部署"]);
    expect(parsed?.groups).toEqual([["vllm"], ["部署"]]);
    expect(parseQuery("   ")).toBeNull();
  });
});

describe("静态端匹配", () => {
  const vllm = tool({
    slug: "vllm",
    name: "vLLM",
    searchTitle: "vllm",
    searchBody: "vllm 高吞吐 推理 引擎",
  });
  const deepseek = tool({
    slug: "deepseek",
    name: "DeepSeek",
    searchTitle: "deepseek",
    searchBody: "deepseek 模型 可用 vllm 部署",
  });
  const ollama = tool({
    slug: "ollama",
    name: "Ollama",
    searchTitle: "ollama",
    searchBody: "ollama 支持 量化 模型",
  });
  const tools = [vllm, deepseek, ollama];

  it("组间必须全部命中，组内任一命中即可", () => {
    expect(scoreStaticRecord(deepseek, [["vllm"], ["部署"]])).toBeGreaterThan(0);
    expect(scoreStaticRecord(vllm, [["vllm"], ["部署"]])).toBe(0);
    expect(scoreStaticRecord(deepseek, [["vllm"], ["量化"]])).toBe(0);
  });

  it("查询词等于工具名或 slug 时只保留该工具", () => {
    const result = queryStaticTools(tools, { q: "vLLM", sort: "recommended", page: 1 });
    expect(result.items.map((item) => item.slug)).toEqual(["vllm"]);
    expect(result.total).toBe(1);

    const bySlug = queryStaticTools(tools, { q: "deepseek", sort: "recommended", page: 1 });
    expect(bySlug.items.map((item) => item.slug)).toEqual(["deepseek"]);
  });

  it("没有同名工具时保持全文匹配", () => {
    const result = queryStaticTools(tools, { q: "量化", sort: "recommended", page: 1 });
    expect(result.items.map((item) => item.slug)).toEqual(["ollama"]);
  });

  it("全站搜索同样按名称收窄工具结果", () => {
    const result = searchStaticSite(
      { tools, feed: [] },
      { q: "ollama", page: 1 },
    );
    expect(result.tools.map((item) => item.slug)).toEqual(["ollama"]);
  });
});

describe("博客匹配", () => {
  const record = { searchTitle: "vllm 推理", searchBody: "本地 部署 量化" };

  it("与静态端使用同一套分组规则", () => {
    expect(scoreBlogRecord(record, [["vllm"], ["部署"]])).toBeGreaterThan(0);
    expect(scoreBlogRecord(record, [["vllm"], ["云端"]])).toBe(0);
    expect(scoreBlogRecord(record, [])).toBe(0);
  });
});
