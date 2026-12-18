import { describe, expect, it } from "vitest";

import {
  callLlmTriage,
  fetchSupplementExcerpt,
  readLlmTriageConfig,
  resolveTriageOutcome,
} from "@/modules/ingest/triage";
import { extractJsonObject, parseTriage } from "@/modules/ingest/triage-schema";

describe("readLlmTriageConfig", () => {
  it("未配置 LLM_API_KEY 时返回 null，默认启用 auto 模式并支持模式与上限配置", () => {
    expect(readLlmTriageConfig({})).toBeNull();
    expect(readLlmTriageConfig({ LLM_API_KEY: "   " })).toBeNull();

    expect(readLlmTriageConfig({ LLM_API_KEY: "sk-default" })).toEqual({
      apiKey: "sk-default",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      mode: "auto",
      maxItems: 25,
      maxAutoApprove: 8,
    });

    expect(
      readLlmTriageConfig({
        LLM_API_KEY: "sk-test",
        LLM_BASE_URL: "https://openrouter.ai/api/v1/",
        LLM_MODEL: "deepseek/deepseek-chat",
        LLM_TRIAGE_MODE: "strict",
        LLM_TRIAGE_LIMIT: "120",
        LLM_TRIAGE_MAX_APPROVE: "99",
      }),
    ).toEqual({
      apiKey: "sk-test",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "deepseek/deepseek-chat",
      mode: "strict",
      maxItems: 60,
      maxAutoApprove: 30,
    });
  });
});

describe("resolveTriageOutcome", () => {
  it("按 auto / strict / draft 三种模式与自动通过上限正确裁决状态", () => {
    expect(resolveTriageOutcome("approve", "auto", 0, 8)).toEqual({ status: "approved", rejectReason: null });
    expect(resolveTriageOutcome("approve", "auto", 8, 8)).toEqual({ status: "pending", rejectReason: null });
    expect(resolveTriageOutcome("maybe", "auto", 0, 8)).toEqual({ status: "pending", rejectReason: null });
    expect(resolveTriageOutcome("reject", "auto", 0, 8)).toEqual({ status: "rejected", rejectReason: "ai-triage" });

    expect(resolveTriageOutcome("maybe", "strict", 0, 8)).toEqual({
      status: "rejected",
      rejectReason: "ai-triage-maybe",
    });
    expect(resolveTriageOutcome("approve", "draft", 0, 8)).toEqual({ status: "pending", rejectReason: null });
    expect(resolveTriageOutcome("reject", "draft", 0, 8)).toEqual({ status: "pending", rejectReason: null });
  });
});

describe("triage-schema", () => {
  it("支持从代码块包裹的输出中提取 JSON 并安全解析 raw.triage", () => {
    const wrapped = '```json\n{"verdict":"approve","reason":"高价值发布"}\n```';
    expect(extractJsonObject(wrapped)).toEqual({ verdict: "approve", reason: "高价值发布" });

    const valid = parseTriage({
      triage: {
        verdict: "approve",
        reason: "本地部署高价值发布",
        titleZh: "SGLang v1.0.0 正式发布",
        summaryZh: "整合 0.5 系列能力进入 1.x 稳定路线，移除旧参数并收紧配置校验。",
        model: "gpt-4o-mini",
        triagedAt: "2026-12-07T08:00:00.000Z",
      },
    });
    expect(valid?.verdict).toBe("approve");
    expect(parseTriage({ triage: { verdict: "invalid" } })).toBeNull();
    expect(parseTriage(null)).toBeNull();
  });
});

describe("callLlmTriage", () => {
  it("校验模型返回并返回强类型预审建议", async () => {
    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test" })!;
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  verdict: "approve",
                  reason: "AMD 本地推理基准面板，实用度高",
                  titleZh: "ggml-org 发布 AMD 的 llama.cpp 基准面板",
                  summaryZh: "支持按硬件与构建版本对比 AMD 平台本地量化推理速度。",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const result = await callLlmTriage(
      {
        id: 34,
        title: "Introducing the llama.cpp benchmark dashboard for AMD",
        excerpt: "",
        url: "https://huggingface.co/blog/ggml-org/llamacpp-amd-bench",
        sourceName: "Hugging Face 博客",
        sourceTrust: "editorial",
        itemType: "blog",
        score: 6,
      },
      ["AMD-specific fork of llama.cpp"],
      config,
      mockFetch,
    );

    expect(result).toEqual({
      verdict: "approve",
      reason: "AMD 本地推理基准面板，实用度高",
      titleZh: "ggml-org 发布 AMD 的 llama.cpp 基准面板",
      summaryZh: "支持按硬件与构建版本对比 AMD 平台本地量化推理速度。",
    });
  });
});

describe("fetchSupplementExcerpt", () => {
  it("从 GitHub Release API 与普通 HTML 提取补充摘要，遇到质询页返回空串", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("api.github.com/repos/sgl-project/sglang/releases/tags/v1.0.0")) {
        return new Response(JSON.stringify({ body: "# SGLang v1.0.0\nConsolidates 0.5 series." }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("blocked.example")) {
        return new Response("<html><head><title>Just a moment...</title></head><body>blocked</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response(
        '<html><head><meta name="description" content="Benchmark dashboard for AMD GPUs."></head><body><main><p>Compare quantizations and track local inference throughput across llama.cpp builds.</p></main></body></html>',
        { status: 200, headers: { "content-type": "text/html" } },
      );
    };

    expect(
      await fetchSupplementExcerpt("https://github.com/sgl-project/sglang/releases/tag/v1.0.0", {
        fetchImpl: mockFetch,
      }),
    ).toContain("Consolidates 0.5 series");

    expect(await fetchSupplementExcerpt("https://blocked.example/post", { fetchImpl: mockFetch })).toBe("");

    expect(await fetchSupplementExcerpt("https://blog.example/post", { fetchImpl: mockFetch })).toContain(
      "Benchmark dashboard for AMD GPUs",
    );
  });
});
