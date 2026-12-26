import { describe, expect, it, vi } from "vitest";

import { scoreBlogRecord } from "@/modules/blog/store";
import { parseQuery } from "@/modules/search/relevance";
import {
  buildTsquery,
  mergeSearchFields,
  queryTokenGroups,
  scoreSearchRecord,
  tokenize,
  toSearchField,
} from "@/modules/search/tokenize";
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

  it("索引字段切分、合并去重与查询分组互不影响", () => {
    expect(toSearchField("vLLM 推理引擎")).toBe("vllm 推理 理引 引擎");
    expect(tokenize("vLLM 推理引擎")).toEqual(["vllm", "推理", "理引", "引擎"]);
    expect(queryTokenGroups("vLLM 推理引擎")).toEqual([["vllm"], ["推理", "理引", "引擎"]]);
    expect(mergeSearchFields("vllm 推理", "", null, undefined, "vllm serving 推理")).toBe("vllm 推理 serving");
    expect(mergeSearchFields("", null, undefined)).toBe("");
  });

  it("重复查询分组会去重且不消耗预算，不同分组共享词元时 tokens 去重不重复计分", () => {
    expect(queryTokenGroups("vllm vllm")).toEqual([["vllm"]]);
    expect(queryTokenGroups(`${"vllm ".repeat(15)} 量化`)).toEqual([["vllm"], ["量化"]]);

    const repeated = parseQuery("vllm vllm");
    expect(repeated?.groups).toEqual([["vllm"]]);
    expect(repeated?.tokens).toEqual(["vllm"]);
    expect(repeated?.tsquery).toBe("vllm:*");

    const overlapping = parseQuery("本地部署 部署");
    expect(overlapping?.groups).toEqual([["本地", "地部", "部署"], ["部署"]]);
    expect(overlapping?.tokens).toEqual(["本地", "地部", "部署"]);

    const record = { searchTitle: "部署", searchBody: "本地" };
    expect(scoreSearchRecord(record, overlapping!.groups)).toBe(4);
    expect(scoreStaticRecord(record, overlapping!.groups)).toBe(4);
    expect(scoreBlogRecord(record, overlapping!.groups)).toBe(4);
  });

  it("parseQuery 保留归一化原词与分组", () => {
    const parsed = parseQuery("  vLLM  部署 ");
    expect(parsed).not.toBeNull();
    expect(parsed?.raw).toBe("vllm 部署");
    expect(parsed?.tokens).toEqual(["vllm", "部署"]);
    expect(parsed?.groups).toEqual([["vllm"], ["部署"]]);
    expect(parseQuery("   ")).toBeNull();
  });

  it("按 Unicode 码点切分扩展平面汉字，不产生孤立代理项，也不在大小写折叠后混入组合音标", () => {
    const loneSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    expect(tokenize("𠮷")).toEqual(["𠮷"]);
    expect(tokenize("𠮷野")).toEqual(["𠮷野"]);
    expect(tokenize("𠮷𠀀")).toEqual(["𠮷𠀀"]);
    expect(tokenize("𠮷野推理")).toEqual(["𠮷野", "野推", "推理"]);

    for (const sample of ["𠮷", "𠮷野", "𠮷𠀀", "𠮷野推理", "𪚥𪛕"]) {
      const tokens = tokenize(sample);
      expect(tokens.length).toBeGreaterThan(0);
      for (const token of tokens) {
        expect(loneSurrogateRe.test(token), `lone surrogate in ${sample}`).toBe(false);
      }
    }

    const unrelatedScore = scoreSearchRecord(
      { searchTitle: toSearchField("𪚥田工具"), searchBody: toSearchField("包含 𪚥𪛕 的工具") },
      queryTokenGroups("𠮷𠀀"),
    );
    expect(unrelatedScore).toBe(0);

    // U+0130 (İ) folds to i + combining dot above (\u0307); tokens must stay pure letters/digits.
    for (const token of [...tokenize("aİb"), ...tokenize("İstanbul")]) {
      expect(/[\p{M}]/u.test(token)).toBe(false);
    }
  });
});

describe("queries.ts listTools 与 getToolFacets 边界防护", () => {
  it("listTools 在非空但不可分词查询时返回空结果，getToolFacets 忽略非法或原型键而不产生 NaN", async () => {
    vi.resetModules();
    let dbSelectCalls = 0;
    const mockToolRows = [
      {
        category: "inference",
        platforms: ["macos", "unexpected_os"],
        pricing: "open",
        hardware: "gpu",
        isOpenSource: true,
      },
      {
        category: "toString",
        platforms: ["linux", "toString"],
        pricing: "unexpected_tier",
        hardware: "unexpected_hw",
        isOpenSource: false,
      },
      {
        category: "constructor",
        platforms: ["docker"],
        pricing: "free",
        hardware: "cpu",
        isOpenSource: false,
      },
      {
        category: "__proto__",
        platforms: ["web"],
        pricing: "paid",
        hardware: "none",
        isOpenSource: false,
      },
    ];

    vi.doMock("next/cache", () => ({
      cacheLife: () => {},
      cacheTag: () => {},
    }));
    vi.doMock("@/db", async () => {
      const actual = await vi.importActual<typeof import("@/db")>("@/db");
      return {
        ...actual,
        getDatabase: () => ({
          select: () => {
            dbSelectCalls += 1;
            const chain = {
              from: () => chain,
              where: async () => mockToolRows,
            };
            return chain;
          },
        }),
      };
    });

    try {
      const { getToolFacets, listTools } = await import("@/modules/content/queries");

      for (const unparseable of ["R", "!!!", "的"]) {
        const res = await listTools({ q: unparseable, sort: "recommended", page: 1 });
        expect(res).toEqual({ items: [], total: 0 });
      }
      expect(dbSelectCalls).toBe(0);

      const facets = await getToolFacets();
      expect(facets.total).toBe(4);
      expect(facets.open).toBe(1);
      expect(facets.categories).toEqual({ inference: 1, toString: 1 });
      expect(facets.pricing).toEqual({ open: 1, free: 1, freemium: 0, paid: 1 });
      expect(facets.hardware).toEqual({ cpu: 1, gpu: 1, "high-end": 0, none: 1 });
      expect(facets.platforms).toEqual({
        macos: 1,
        windows: 0,
        linux: 1,
        docker: 1,
        ios: 0,
        android: 0,
        web: 1,
      });
      for (const group of [facets.categories, facets.pricing, facets.hardware, facets.platforms]) {
        for (const value of Object.values(group)) {
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    } finally {
      vi.doUnmock("next/cache");
      vi.doUnmock("@/db");
      vi.resetModules();
    }
  });
});

describe("静态端匹配", () => {
  const vllm = tool({
    slug: "vllm",
    name: "vLLM",
    category: "inference",
    stars: 40000,
    searchTitle: toSearchField("vLLM", "高吞吐推理引擎"),
    searchBody: toSearchField("vllm 高吞吐 推理 引擎"),
  });
  const deepseek = tool({
    slug: "deepseek",
    name: "DeepSeek",
    category: "models",
    stars: 50000,
    searchTitle: toSearchField("DeepSeek", "开源大模型"),
    searchBody: toSearchField("deepseek 模型 可用 vllm 部署 也支持 ollama"),
  });
  const ollama = tool({
    slug: "ollama",
    name: "Ollama",
    category: "inference",
    stars: 120000,
    searchTitle: toSearchField("Ollama", "本地推理运行时"),
    searchBody: toSearchField("ollama 支持 量化 模型"),
  });
  const openWebui = tool({
    slug: "open-webui",
    name: "Open WebUI",
    category: "chat",
    stars: 80000,
    searchTitle: toSearchField("Open WebUI", "本地聊天前端"),
    searchBody: toSearchField("支持对接 Ollama 与 OpenAI 接口"),
  });
  const whisper = tool({
    slug: "whisper",
    name: "Whisper",
    category: "av",
    stars: 70000,
    searchTitle: toSearchField("Whisper", "OpenAI 语音识别模型"),
    searchBody: toSearchField("多语言语音转文字"),
  });
  const fasterWhisper = tool({
    slug: "faster-whisper",
    name: "faster-whisper",
    category: "av",
    stars: 95000,
    searchTitle: toSearchField("faster-whisper", "基于 CTranslate2 的 Whisper 重写实现"),
    searchBody: toSearchField("更快更省显存的 Whisper 推理库"),
  });
  const whisperCpp = tool({
    slug: "whisper-cpp",
    name: "whisper.cpp",
    category: "av",
    stars: 85000,
    searchTitle: toSearchField("whisper.cpp", "用 C/C++ 移植的 Whisper"),
    searchBody: toSearchField("纯 CPU 边缘设备运行 Whisper"),
  });
  const funasr = tool({
    slug: "funasr",
    name: "FunASR",
    category: "av",
    stars: 99000,
    searchTitle: toSearchField("FunASR", "中文语音识别工具箱"),
    searchBody: toSearchField("中文识别常与 Whisper 对比"),
  });
  const sdWebuiForge = tool({
    slug: "sd-webui-forge",
    name: "Stable Diffusion WebUI Forge（Forge Neo）",
    category: "image",
    stars: 20000,
    searchTitle: toSearchField("Stable Diffusion WebUI Forge（Forge Neo）", "A1111 改进版"),
    searchBody: toSearchField("图像生成界面"),
  });
  const vramCalculator = tool({
    slug: "accurate-gguf-vram-calculator",
    name: "Accurate GGUF Memory Calculator",
    category: "resources",
    stars: 5000,
    searchTitle: toSearchField("Accurate GGUF Memory Calculator", "估算显存占用"),
    searchBody: toSearchField("粘贴 GGUF 链接估算内存"),
  });
  const willItRun = tool({
    slug: "willitrun-ai",
    name: "Will It Run AI",
    category: "resources",
    stars: 4000,
    searchTitle: toSearchField("Will It Run AI", "检测显卡或 Mac 可运行的本地模型"),
    searchBody: toSearchField("本地模型运行速度估算"),
  });
  const executetorch = tool({
    slug: "executetorch",
    name: "ExecuTorch",
    category: "inference",
    stars: 15000,
    searchTitle: toSearchField("ExecuTorch", "PyTorch 端侧推理栈"),
    searchBody: toSearchField("在手机和嵌入式设备上运行模型"),
  });
  const selfLlm = tool({
    slug: "self-llm",
    name: "self-llm（开源大模型食用指南）",
    category: "resources",
    stars: 30000,
    searchTitle: toSearchField("self-llm（开源大模型食用指南）", "中文教程"),
    searchBody: toSearchField("本地部署和微调开源大模型"),
  });
  const selfLlmMention = tool({
    slug: "llm-handbook",
    name: "LLM Handbook",
    category: "resources",
    stars: 35000,
    searchTitle: toSearchField("LLM Handbook", "入门指南"),
    searchBody: toSearchField("收录 self-llm 开源大模型食用指南 精选章节"),
  });

  const tools = [
    vllm,
    deepseek,
    ollama,
    openWebui,
    whisper,
    fasterWhisper,
    whisperCpp,
    funasr,
    sdWebuiForge,
    vramCalculator,
    willItRun,
    executetorch,
    selfLlm,
    selfLlmMention,
  ];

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

  it("带筛选条件搜索时仅在当前筛选范围内判定同名收窄", () => {
    const inChat = queryStaticTools(tools, {
      q: "ollama",
      category: "chat",
      sort: "recommended",
      page: 1,
    });
    expect(inChat.items.map((item) => item.slug)).toEqual(["open-webui"]);
    expect(inChat.total).toBe(1);

    const inInference = queryStaticTools(tools, {
      q: "ollama",
      category: "inference",
      sort: "recommended",
      page: 1,
    });
    expect(inInference.items.map((item) => item.slug)).toEqual(["ollama"]);
    expect(inInference.total).toBe(1);
  });

  it("同名衍生家族全部保留且精确匹配排第一，排除仅正文提及的工具", () => {
    const dir = queryStaticTools(tools, { q: "whisper", sort: "recommended", page: 1 });
    expect(dir.items.map((item) => item.slug)).toEqual(["whisper", "faster-whisper", "whisper-cpp"]);
    expect(dir.total).toBe(3);

    const site = searchStaticSite({ tools, feed: [] }, { q: "whisper", page: 1 });
    expect(site.tools.map((item) => item.slug)).toEqual(["whisper", "faster-whisper", "whisper-cpp"]);
  });

  it("未入全文索引的精确 slug 依然能命中", () => {
    for (const record of [sdWebuiForge, vramCalculator, willItRun, executetorch]) {
      expect(scoreStaticRecord(record, queryTokenGroups(record.slug))).toBe(0);

      const dir = queryStaticTools(tools, { q: record.slug, sort: "recommended", page: 1 });
      expect(dir.items.map((item) => item.slug), record.slug).toEqual([record.slug]);

      const site = searchStaticSite({ tools, feed: [] }, { q: record.slug, page: 1 });
      expect(site.tools.map((item) => item.slug), record.slug).toEqual([record.slug]);
    }
  });

  it("全角与半角 NFKC 等价名称触发精确收窄", () => {
    const fullwidth = queryStaticTools(tools, {
      q: "self-llm（开源大模型食用指南）",
      sort: "recommended",
      page: 1,
    });
    expect(fullwidth.items.map((item) => item.slug)).toEqual(["self-llm"]);

    const halfwidth = queryStaticTools(tools, {
      q: "self-llm(开源大模型食用指南)",
      sort: "recommended",
      page: 1,
    });
    expect(halfwidth.items.map((item) => item.slug)).toEqual(["self-llm"]);

    const spaced = queryStaticTools([selfLlm, vllm], {
      q: "self-llm (开源大模型食用指南)",
      sort: "recommended",
      page: 1,
    });
    expect(spaced.items.map((item) => item.slug)).toEqual(["self-llm"]);
  });

  it("没有同名工具时保持全文匹配", () => {
    const result = queryStaticTools(tools, { q: "量化", sort: "recommended", page: 1 });
    expect(result.items.map((item) => item.slug)).toEqual(["ollama"]);
  });

  it("全站搜索同样按名称收窄工具结果", () => {
    const result = searchStaticSite({ tools, feed: [] }, { q: "ollama", page: 1 });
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
