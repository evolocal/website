import { afterEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db";
import {
  callLlmTriage,
  fetchSupplementExcerpt,
  readLlmTriageConfig,
  resolveTriageOutcome,
  runTriage,
} from "@/modules/ingest/triage";
import { extractJsonObject, parseTriage } from "@/modules/ingest/triage-schema";

afterEach(() => {
  vi.restoreAllMocks();
});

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

  it("支持 LLM_TRIAGE_MAX_APPROVE=0、空白可选字段回落默认值与合法 http baseUrl", () => {
    const zeroApprove = readLlmTriageConfig({
      LLM_API_KEY: "sk-test",
      LLM_TRIAGE_MAX_APPROVE: "0",
    });
    expect(zeroApprove?.maxAutoApprove).toBe(0);
    expect(resolveTriageOutcome("approve", "auto", 0, zeroApprove!.maxAutoApprove)).toEqual({
      status: "pending",
      rejectReason: null,
    });

    expect(
      readLlmTriageConfig({
        LLM_API_KEY: "sk-test",
        LLM_BASE_URL: "   ",
        LLM_TRIAGE_MODE: "",
        LLM_TRIAGE_LIMIT: "  ",
        LLM_TRIAGE_MAX_APPROVE: "",
      }),
    ).toEqual({
      apiKey: "sk-test",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      mode: "auto",
      maxItems: 25,
      maxAutoApprove: 8,
    });

    expect(
      readLlmTriageConfig({
        LLM_API_KEY: "sk-test",
        LLM_BASE_URL: "http://127.0.0.1:8080/v1/",
        LLM_TRIAGE_MODE: " DRAFT ",
      }),
    ).toMatchObject({
      baseUrl: "http://127.0.0.1:8080/v1",
      mode: "draft",
    });
  });

  it("非法 LLM_TRIAGE_MAX_APPROVE / LLM_TRIAGE_MODE / LLM_BASE_URL / LLM_TRIAGE_LIMIT 显式报错而非静默回退", () => {
    for (const badApprove of ["-1", "-0", "abc", "1.5"]) {
      expect(() =>
        readLlmTriageConfig({ LLM_API_KEY: "sk-test", LLM_TRIAGE_MAX_APPROVE: badApprove }),
      ).toThrow(/LLM_TRIAGE_MAX_APPROVE/);
    }

    for (const badMode of ["dry-run", "off", "manual"]) {
      expect(() =>
        readLlmTriageConfig({ LLM_API_KEY: "sk-test", LLM_TRIAGE_MODE: badMode }),
      ).toThrow(/LLM_TRIAGE_MODE/);
    }

    for (const badUrl of ["llm-proxy.internal/v1", "ftp://proxy.internal/v1", "javascript:alert(1)"]) {
      expect(() =>
        readLlmTriageConfig({ LLM_API_KEY: "sk-test", LLM_BASE_URL: badUrl }),
      ).toThrow(/LLM_BASE_URL/);
    }

    for (const badLimit of ["0", "-5", "abc", "2.5"]) {
      expect(() =>
        readLlmTriageConfig({ LLM_API_KEY: "sk-test", LLM_TRIAGE_LIMIT: badLimit }),
      ).toThrow(/LLM_TRIAGE_LIMIT/);
    }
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

  it("非 JSON HTTP 200 代理响应时抛出脱敏可读错误并记录 triage_llm_invalid_json", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test" })!;
    const mockFetch: typeof fetch = async () =>
      new Response(
        "<html><title>502 Bad Gateway</title><body>Authorization: Bearer sk-secret-proxy-token-999</body></html>",
        { status: 200, headers: { "content-type": "text/html" } },
      );

    await expect(
      callLlmTriage(
        {
          id: 99,
          title: "llama.cpp release",
          excerpt: "New backend",
          url: "https://github.com/ggml-org/llama.cpp/releases/tag/b5000",
          sourceName: "llama.cpp",
          sourceTrust: "official",
          itemType: "release",
          score: 8,
        },
        [],
        config,
        mockFetch,
      ),
    ).rejects.toThrow(/LLM 返回非 JSON 响应（HTTP 200）/);

    expect(errSpy).toHaveBeenCalledTimes(1);
    const log = JSON.parse(String(errSpy.mock.calls[0]![0])) as Record<string, unknown>;
    expect(log).toMatchObject({
      level: "error",
      component: "ingest:triage",
      event: "triage_llm_invalid_json",
      candidate_id: 99,
      status: 200,
    });
    expect(typeof log.elapsed_ms).toBe("number");
    expect(String(log.body_snippet)).toContain("502 Bad Gateway");
    expect(String(log.body_snippet)).not.toContain("sk-secret-proxy-token-999");
  });
});

describe("runTriage structured observability", () => {
  it("记录 triage_run_started、triage_item_failed 与 triage_run_completed 结构化日志", async () => {
    const infoSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    let selectCall = 0;
    const fakeDb = {
      select() {
        const idx = selectCall++;
        const rows =
          idx === 0
            ? [
                {
                  id: 7,
                  title: "Broken proxy candidate",
                  titleZh: null,
                  excerpt: "A sufficiently long local AI excerpt so no supplement fetch is needed for this test case.",
                  summaryZh: null,
                  url: "https://example.com/item-7",
                  itemType: "release",
                  score: 7,
                  raw: {},
                  sourceName: "Ollama",
                  sourceTrust: "official",
                },
              ]
            : [];
        const query = {
          from: () => query,
          innerJoin: () => query,
          where: () => query,
          orderBy: () => query,
          limit: async () => rows,
        };
        return query;
      },
      update() {
        return { set: () => ({ where: async () => [] }) };
      },
    } as unknown as Database;

    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test" })!;
    const summary = await runTriage(fakeDb, {
      config,
      enrichApprovedLimit: 0,
      fetchImpl: async () => new Response("<html>upstream proxy error</html>", { status: 200 }),
    });

    expect(summary.processed).toBe(0);
    expect(summary.errors).toHaveLength(1);
    expect(errSpy).toHaveBeenCalledTimes(1);

    const infoEvents = infoSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    const warnEvents = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    const started = infoEvents.find((e) => e.event === "triage_run_started");
    const completed = infoEvents.find((e) => e.event === "triage_run_completed");
    const failed = warnEvents.find((e) => e.event === "triage_item_failed");

    expect(started).toMatchObject({ component: "ingest:triage", pending_count: 1 });
    expect(failed).toMatchObject({ component: "ingest:triage", item_id: 7, stage: "pending" });
    expect(completed).toMatchObject({ component: "ingest:triage", processed: 0, error_count: 1 });
    expect(typeof completed?.elapsed_ms).toBe("number");
    expect(started?.run_id).toBe(failed?.run_id);
    expect(started?.run_id).toBe(completed?.run_id);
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
