import { afterEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

import type { Database } from "@/db";
import { runIngest } from "@/modules/ingest/run";
import { refreshStars } from "@/modules/ingest/store";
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

  it("清理模型返回字段中的 NUL 字节，并在纯 NUL 字段时在落库前显式拒绝", async () => {
    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test" })!;
    const candidate = {
      id: 101,
      title: "Ollama v0.9",
      excerpt: "Release notes for local inference.",
      url: "https://example.com/ollama",
      sourceName: "Ollama",
      sourceTrust: "official" as const,
      itemType: "release" as const,
      score: 9,
    };

    const sanitized = await callLlmTriage(
      candidate,
      [],
      config,
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    verdict: "approve",
                    reason: "核心\u0000更新",
                    titleZh: "含空字符\u0000标题",
                    summaryZh: "包含\u0000空字符的导读摘要。",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    expect(sanitized).toEqual({
      verdict: "approve",
      reason: "核心更新",
      titleZh: "含空字符标题",
      summaryZh: "包含空字符的导读摘要。",
    });

    await expect(
      callLlmTriage(
        candidate,
        [],
        config,
        async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      verdict: "approve",
                      reason: "正常理由",
                      titleZh: "\u0000  \u0000",
                      summaryZh: "正常导读摘要内容。",
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      ),
    ).rejects.toThrow(/LLM JSON 字段不合法：titleZh/);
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
        return { set: () => ({ where: () => ({ returning: async () => [] }) }) };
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

const pgDialect = new PgDialect();

function makePendingRow(id: number, title: string) {
  return {
    id,
    title,
    titleZh: null,
    excerpt: "A sufficiently long local AI release excerpt exceeding eighty characters so no supplement fetch runs.",
    summaryZh: null,
    url: `https://example.com/item-${id}`,
    itemType: "release" as const,
    score: 10 - id,
    raw: { matchedTerms: ["llama.cpp"] },
    sourceName: "Ollama",
    sourceTrust: "official" as const,
  };
}

function makeApproveLlmFetch(): typeof fetch {
  let n = 0;
  return async () => {
    n += 1;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: "approve",
                reason: "高价值本地推理更新",
                titleZh: `中文标题 ${n}`,
                summaryZh: "完整且准确的本地 AI 发布导读摘要内容。",
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
}

describe("runTriage concurrency, quota, and atomic JSONB merge", () => {
  it("拒绝非法 concurrency 参数而非静默跳过全部待审条目", async () => {
    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test" })!;
    const untouchedDb = {} as unknown as Database;

    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(runTriage(untouchedDb, { config, concurrency: bad, enrichApprovedLimit: 0 })).rejects.toThrow(
        RangeError,
      );
    }
  });

  it("0 行并发更新与 DB 写失败均不消耗 maxAutoApprove 配额、不虚增统计，且使用 SQL 原子合并 raw", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const pendingRows = [makePendingRow(1, "Item 1"), makePendingRow(2, "Item 2"), makePendingRow(3, "Item 3")];
    const approvedRows = [
      {
        id: 10,
        title: "Approved 10",
        excerpt: "A sufficiently long local AI release excerpt exceeding eighty characters so no supplement fetch runs.",
        summaryZh: null,
        url: "https://example.com/a10",
        itemType: "release" as const,
        score: 8,
        raw: {},
        sourceName: "Ollama",
        sourceTrust: "official" as const,
      },
      {
        id: 11,
        title: "Approved 11",
        excerpt: "A sufficiently long local AI release excerpt exceeding eighty characters so no supplement fetch runs.",
        summaryZh: null,
        url: "https://example.com/a11",
        itemType: "release" as const,
        score: 8,
        raw: {},
        sourceName: "Ollama",
        sourceTrust: "official" as const,
      },
    ];

    const capturedSets: Array<Record<string, unknown>> = [];
    let selectCall = 0;
    let updateCall = 0;
    const fakeDb = {
      select() {
        const idx = selectCall++;
        const rows = idx === 0 ? pendingRows : idx === 1 ? approvedRows : [];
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
        return {
          set(values: Record<string, unknown>) {
            capturedSets.push(values);
            return {
              where() {
                return {
                  async returning() {
                    const call = ++updateCall;
                    if (call === 1) return []; // Item 1 concurrently rejected by admin (0 rows)
                    if (call === 2) throw new Error("simulated db write error"); // Item 2 DB failure
                    if (call === 3) return [{ id: 3 }]; // Item 3 inherits unused maxAutoApprove quota!
                    if (call === 4) return []; // Approved 10 concurrently enriched (0 rows)
                    return [{ id: 11 }]; // Approved 11 updated
                  },
                };
              },
            };
          },
        };
      },
    } as unknown as Database;

    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test", LLM_TRIAGE_MAX_APPROVE: "1" })!;
    const summary = await runTriage(fakeDb, {
      config,
      concurrency: 1,
      enrichApprovedLimit: 2,
      fetchImpl: makeApproveLlmFetch(),
    });

    expect(summary).toMatchObject({
      processed: 1,
      approvedSuggested: 1,
      autoApproved: 1,
      autoRejected: 0,
      keptPending: 0,
      enrichedApproved: 1,
    });
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]?.id).toBe(2);
    expect(capturedSets[2]?.status).toBe("approved");

    // Verify raw is updated with an atomic SQL jsonb merge expression, not a stale JS object snapshot
    const rawExpr = capturedSets[2]?.raw as Parameters<typeof pgDialect.sqlToQuery>[0];
    const compiled = pgDialect.sqlToQuery(rawExpr);
    expect(compiled.sql).toContain("||");
    expect(compiled.sql).toContain("::jsonb");
    expect(compiled.sql).toContain("jsonb_typeof");
  });

  it("高并发下预占审批槽位，避免并发泳道同时突破 maxAutoApprove 上限", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    const pendingRows = [makePendingRow(1, "Concurrent 1"), makePendingRow(2, "Concurrent 2")];
    const statusesWritten: Array<unknown> = [];
    let selectCall = 0;
    const fakeDb = {
      select() {
        const idx = selectCall++;
        const rows = idx === 0 ? pendingRows : [];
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
        return {
          set(values: Record<string, unknown>) {
            statusesWritten.push(values.status ?? "pending");
            return {
              where() {
                return {
                  async returning() {
                    await new Promise((r) => setTimeout(r, 15));
                    return [{ id: 1 }];
                  },
                };
              },
            };
          },
        };
      },
    } as unknown as Database;

    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test", LLM_TRIAGE_MAX_APPROVE: "1" })!;
    const summary = await runTriage(fakeDb, {
      config,
      concurrency: 2,
      enrichApprovedLimit: 0,
      fetchImpl: makeApproveLlmFetch(),
    });

    expect(summary.processed).toBe(2);
    expect(summary.autoApproved).toBe(1);
    expect(summary.keptPending).toBe(1);
    expect(statusesWritten.filter((s) => s === "approved")).toHaveLength(1);
  });

  it("stops pending and approvedNeedZh DB updates immediately when lock AbortSignal fires", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const controller = new AbortController();
    const pendingRows = [makePendingRow(1, "Pending 1"), makePendingRow(2, "Pending 2")];
    const approvedRows = [
      {
        id: 20,
        title: "Approved 20",
        excerpt: "A sufficiently long local AI release excerpt exceeding eighty characters so no supplement fetch runs.",
        summaryZh: null,
        url: "https://example.com/a20",
        itemType: "release" as const,
        score: 8,
        raw: {},
        sourceName: "Ollama",
        sourceTrust: "official" as const,
      },
    ];

    let selectCall = 0;
    const updateCalls = vi.fn();
    const fakeDb = {
      select() {
        const idx = selectCall++;
        const rows = idx === 0 ? pendingRows : idx === 1 ? approvedRows : [];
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
        updateCalls();
        return {
          set: () => ({
            where: () => ({
              returning: async () => [{ id: 1 }],
            }),
          }),
        };
      },
    } as unknown as Database;

    let llmCalls = 0;
    const abortingFetch: typeof fetch = async (_url, init) => {
      llmCalls += 1;
      controller.abort(new Error("advisory lock lost"));
      expect(init?.signal?.aborted).toBe(true);
      // Even if a fetch mock resolves right as abort fires, runTriage must NOT write to DB.
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  verdict: "approve",
                  reason: "高价值更新",
                  titleZh: "中文标题",
                  summaryZh: "完整且准确的本地 AI 发布导读摘要内容。",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const config = readLlmTriageConfig({ LLM_API_KEY: "sk-test" })!;
    const summary = await runTriage(fakeDb, {
      config,
      concurrency: 1,
      enrichApprovedLimit: 1,
      fetchImpl: abortingFetch,
      signal: controller.signal,
    });

    expect(llmCalls).toBe(1);
    expect(updateCalls).not.toHaveBeenCalled();
    expect(summary.processed).toBe(0);
    expect(summary.enrichedApproved).toBe(0);
    expect(summary.errors).toHaveLength(0);
  });
});

describe("runIngest last_fetched_at preservation & plain-text titles", () => {
  it("仅在抓取成功时更新 sources.last_fetched_at，并保留非 RSS 来源纯文本标题中的尖括号", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const now = new Date("2026-12-26T00:00:00Z");
    const mockSources = [
      {
        id: 1,
        name: "Flaky RSS",
        type: "rss" as const,
        url: "https://flaky.example/feed.xml",
        query: null,
        homeUrl: null,
        trust: "official" as const,
        autoApprove: false,
        enabled: true,
        minScore: 0,
        note: null,
        lastFetchedAt: null,
        lastStatus: null,
        lastError: null,
        lastItemCount: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 2,
        name: "HN",
        type: "hn_query" as const,
        url: null,
        query: "llama.cpp",
        homeUrl: null,
        trust: "community" as const,
        autoApprove: false,
        enabled: true,
        minScore: 0,
        note: null,
        lastFetchedAt: null,
        lastStatus: null,
        lastError: null,
        lastItemCount: null,
        createdAt: now,
        updatedAt: now,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("flaky.example")) return new Response("unavailable", { status: 503 });
        if (url.includes("hn.algolia.com")) {
          return Response.json({
            hits: [
              {
                objectID: "99",
                title: "Why C++ <map> and <script>...</script> matter in llama.cpp",
                url: "https://example.com/hn-99",
                points: 42,
                num_comments: 10,
                created_at_i: Math.floor(now.getTime() / 1000) - 3600,
                author: "dev",
              },
            ],
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const insertedFeedValues: Array<Array<Record<string, unknown>>> = [];
    const executedSql: string[] = [];
    let selectCall = 0;
    let insertCall = 0;
    const fakeDb = {
      insert() {
        const call = ++insertCall;
        return {
          values(vals: unknown) {
            if (call === 1) {
              return { returning: async () => [{ id: 55 }] };
            }
            insertedFeedValues.push(vals as Array<Record<string, unknown>>);
            return {
              onConflictDoNothing: () => ({
                returning: async () => [{ id: 100, status: "pending" }],
              }),
            };
          },
        };
      },
      select() {
        const idx = selectCall++;
        const rows = idx === 0 ? mockSources : [];
        const query = {
          from: () => query,
          where: () => ({
            orderBy: () => ({
              limit: async () => rows,
              then: (resolve: (v: unknown) => void) => resolve(rows),
            }),
            then: (resolve: (v: unknown) => void) => resolve(rows),
          }),
        };
        return query;
      },
      execute: async (query: Parameters<typeof pgDialect.sqlToQuery>[0]) => {
        executedSql.push(pgDialect.sqlToQuery(query).sql);
      },
      update() {
        return { set: () => ({ where: async () => undefined }) };
      },
    } as unknown as Database;

    const summary = await runIngest(fakeDb, { trigger: "cron", now });
    expect(summary.sourcesOk).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(insertedFeedValues[0]?.[0]?.title).toBe("Why C++ <map> and <script>...</script> matter in llama.cpp");

    const sourceUpdateSql = executedSql.find((s) => s.includes("last_fetched_at")) ?? "";
    expect(sourceUpdateSql.toLowerCase()).toContain("case");
    expect(sourceUpdateSql.toLowerCase()).toContain("when v.last_status = 'ok'");
    expect(sourceUpdateSql.toLowerCase()).toContain("else s.last_fetched_at");
  });
});

describe("refreshStars outage visibility, queue rotation, and integer validation", () => {
  it("全部失败时返回非空 error 且推进 stars_fetched_at 防止坏仓库饿死后续仓库", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("repo-503")) return new Response("Service Unavailable", { status: 503 });
        if (url.includes("repo-rst")) throw new TypeError("fetch failed");
        return Response.json({ id: 3, name: "repo-empty" }, { status: 200 });
      }),
    );

    const executed: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                { id: 1, repoFullName: "org/repo-503" },
                { id: 2, repoFullName: "org/repo-rst" },
                { id: 3, repoFullName: "org/repo-empty" },
              ],
            }),
          }),
        }),
      }),
      execute: async (query: Parameters<typeof pgDialect.sqlToQuery>[0]) => {
        executed.push(pgDialect.sqlToQuery(query));
      },
    } as unknown as Database;

    const res = await refreshStars(fakeDb, { now: new Date("2026-12-26T00:00:00Z") });
    expect(res.refreshed).toBe(0);
    expect(res.error).toMatch(/全部失败（3\/3）/);
    expect(executed).toHaveLength(1);
    expect(executed[0]!.sql.toLowerCase()).toContain("coalesce(v.stars, t.stars)");
    expect(executed[0]!.sql.toLowerCase()).toContain("null::integer");
    expect(executed[0]!.params).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it("忽略浮点/负值/NaN/越界 stargazers_count 而不破坏同批健康仓库，且限流时不推进未完成行", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("repo-float")) return Response.json({ stargazers_count: 12.5 }, { status: 200 });
        if (url.includes("repo-neg")) return Response.json({ stargazers_count: -5 }, { status: 200 });
        if (url.includes("repo-overflow")) return Response.json({ stargazers_count: 3_000_000_000 }, { status: 200 });
        if (url.includes("repo-zero")) return Response.json({ stargazers_count: 0 }, { status: 200 });
        if (url.includes("repo-ok")) return Response.json({ stargazers_count: 9999 }, { status: 200 });
        if (url.includes("repo-429")) return new Response("rate limited", { status: 429 });
        return new Response("not found", { status: 404 });
      }),
    );

    const executed: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                { id: 1, repoFullName: "org/repo-float" },
                { id: 2, repoFullName: "org/repo-neg" },
                { id: 3, repoFullName: "org/repo-overflow" },
                { id: 4, repoFullName: "org/repo-zero" },
                { id: 5, repoFullName: "org/repo-ok" },
                { id: 6, repoFullName: "org/repo-429" },
                { id: 7, repoFullName: "org/repo-after-limit" },
              ],
            }),
          }),
        }),
      }),
      execute: async (query: Parameters<typeof pgDialect.sqlToQuery>[0]) => {
        executed.push(pgDialect.sqlToQuery(query));
      },
    } as unknown as Database;

    const res = await refreshStars(fakeDb, { now: new Date("2026-12-26T00:00:00Z") });
    expect(res.refreshed).toBe(2);
    expect(res.error).toContain("429");
    expect(executed).toHaveLength(1);
    const params = executed[0]!.params;
    expect(params).toContain(0);
    expect(params).toContain(9999);
    expect(params).not.toContain(12.5);
    expect(params).not.toContain(-5);
    expect(params).not.toContain(3_000_000_000);
    // Rate-limited row 6 and subsequent row 7 must not have stars_fetched_at advanced
    expect(params).not.toContain(6);
    expect(params).not.toContain(7);
  });
});
