import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarksSummaryBar } from "@/components/site/benchmarks-summary";
import {
  AGENT_INTERACTION_SUITE,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import {
  buildHardwareIndex,
  officialToRow,
  summarize,
} from "@/modules/community/benchmark-rows";
import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { parseOfficialCatalogBundle } from "@/modules/community/official-catalog";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

const CJK_RE = /[\u4e00-\u9fff]/;

function makeAgentMetrics(overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: "dima",
    agent_version: "0.4.2",
    protocol_mode: "native_chat",
    scenario_id: "repo-fix-200k",
    context_tier: 204800,
    actual_context_min_tokens: 131072,
    actual_context_median_tokens: 163840,
    actual_context_max_tokens: 196608,
    sweet_spot_reached: true,
    cold_prefill_tps: 485.4,
    cold_ttft_s: 26.8,
    prefill_source: "engine",
    warm_ttft_p50_ms: 820,
    warm_ttft_p95_ms: 1450,
    incremental_prefill_tps: 1020.5,
    cache_hit_rate: 0.924,
    agent_prefix_stability: 0.971,
    decode_tps_median: 42.3,
    decode_curve: [
      {
        bucket: "128k",
        min_tokens: 131072,
        max_tokens: 163839,
        turns: 6,
        decode_tps_median: 48.0,
        warm_ttft_median_ms: 740,
      },
      {
        bucket: "160k",
        min_tokens: 163840,
        max_tokens: 196608,
        turns: 8,
        decode_tps_median: 38.4,
        warm_ttft_median_ms: 910,
      },
    ],
    primary_turns: 14,
    total_tool_calls: 22,
    valid_tool_call_rate: 0.955,
    protocol_errors: 1,
    compaction_count: 1,
    completion_status: "completed",
    wall_time_s: 156.4,
    model_time_s: 132.1,
    agent_overhead_s: 24.3,
    ...overrides,
  };
}

function makeAgentSubmission(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: "community-submission.v1" as const,
    source_manifest_sha256: "a".repeat(64),
    artifact_id: "model-qwen3-coder-30b-q4",
    engine: "llama-cpp",
    backend: "metal",
    suite: AGENT_INTERACTION_SUITE,
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off" as const,
    speed_metric: "decode_tps" as const,
    speed_tps: 42.3,
    passed: 9,
    total: 10,
    pass_rate: 0.9,
    peak_mem_bytes: 28_000_000_000,
    hardware_label: "Apple M4 Max 128GB",
    hardware_class: "apple-m4-max-128g",
    agent_id: "dima",
    agent_metrics: makeAgentMetrics(),
    ...overrides,
  };
}

describe("agent-interaction submission validation parity (Zod vs Edge)", () => {
  it("accepts valid dima and codex submissions and preserves explicit nulls without coercing to 0", () => {
    const dimaPayload = makeAgentSubmission();
    const edgeDima = parseCommunitySubmission(dimaPayload);
    const zodDima = communitySubmissionInputSchema.parse(dimaPayload);
    expect(edgeDima).toEqual(zodDima);
    expect(edgeDima.agent_id).toBe("dima");
    expect(edgeDima.agent_metrics?.decode_curve).toHaveLength(2);

    const codexWithNulls = makeAgentSubmission({
      agent_id: "codex",
      agent_metrics: makeAgentMetrics({
        agent_id: "codex",
        protocol_mode: "responses_to_chat_bridge",
        context_tier: 131072,
        actual_context_min_tokens: null,
        actual_context_median_tokens: null,
        actual_context_max_tokens: null,
        cold_prefill_tps: null,
        cold_ttft_s: null,
        prefill_source: null,
        warm_ttft_p50_ms: null,
        warm_ttft_p95_ms: null,
        incremental_prefill_tps: null,
        cache_hit_rate: null,
        agent_prefix_stability: null,
        decode_tps_median: null,
        decode_curve: [],
        valid_tool_call_rate: null,
        wall_time_s: null,
        model_time_s: null,
        agent_overhead_s: null,
      }),
    });

    const edgeCodex = parseCommunitySubmission(codexWithNulls);
    const zodCodex = communitySubmissionInputSchema.parse(codexWithNulls);
    expect(edgeCodex).toEqual(zodCodex);
    expect(edgeCodex.agent_metrics?.cold_prefill_tps).toBeNull();
    expect(edgeCodex.agent_metrics?.warm_ttft_p50_ms).toBeNull();
    expect(edgeCodex.agent_metrics?.cache_hit_rate).toBeNull();
    expect(edgeCodex.agent_metrics?.valid_tool_call_rate).toBeNull();

    for (const dynamicAgentId of ["pi", "dsh", "ext-agent", "acme.agent_v2"]) {
      const dynamicPayload = makeAgentSubmission({
        agent_id: dynamicAgentId,
        agent_metrics: makeAgentMetrics({ agent_id: dynamicAgentId }),
      });
      const edgeDynamic = parseCommunitySubmission(dynamicPayload);
      const zodDynamic = communitySubmissionInputSchema.parse(dynamicPayload);
      expect(edgeDynamic).toEqual(zodDynamic);
      expect(edgeDynamic.agent_id).toBe(dynamicAgentId);
      expect(edgeDynamic.agent_metrics?.agent_id).toBe(dynamicAgentId);
    }

    for (const edgeCaseMetrics of [
      makeAgentMetrics({ total_tool_calls: 0, valid_tool_call_rate: null, protocol_errors: 0 }),
      makeAgentMetrics({ total_tool_calls: 0, valid_tool_call_rate: 0, protocol_errors: 0 }),
      makeAgentMetrics({
        total_tool_calls: 0,
        valid_tool_call_rate: null,
        protocol_errors: 5,
        completion_status: "tool_protocol_error",
      }),
      makeAgentMetrics({
        total_tool_calls: 0,
        valid_tool_call_rate: 0,
        protocol_errors: 2,
        completion_status: "tool_protocol_error",
      }),
      makeAgentMetrics({
        actual_context_min_tokens: 4096,
        actual_context_median_tokens: 4096,
        actual_context_max_tokens: 4096,
        wall_time_s: 12.5,
        model_time_s: 12.5,
      }),
    ]) {
      const sample = makeAgentSubmission({ agent_metrics: edgeCaseMetrics });
      expect(parseCommunitySubmission(sample)).toEqual(communitySubmissionInputSchema.parse(sample));
    }
  });

  it("rejects legacy zh-context-speed, mismatched suite versions, missing/inconsistent agent fields, and invalid bounds", () => {
    const legacyPayload = {
      ...makeAgentSubmission(),
      suite: "zh-context-speed",
      bundle_version: "2026.1.0",
      agent_id: null,
      agent_metrics: null,
    };
    expect(communitySubmissionInputSchema.safeParse(legacyPayload).success).toBe(false);
    expect(() => parseCommunitySubmission(legacyPayload)).toThrow("unsupported_suite_or_bundle_version");

    const nonAgentWithMetrics = {
      ...makeAgentSubmission(),
      suite: "zh-core",
      bundle_version: "3.1.0",
    };
    expect(communitySubmissionInputSchema.safeParse(nonAgentWithMetrics).success).toBe(false);
    expect(() => parseCommunitySubmission(nonAgentWithMetrics)).toThrow("agent_metrics_not_allowed");

    const nonAgentWithIdOnly = {
      ...makeAgentSubmission(),
      suite: "zh-core",
      bundle_version: "3.1.0",
      agent_metrics: null,
    };
    expect(communitySubmissionInputSchema.safeParse(nonAgentWithIdOnly).success).toBe(false);
    expect(() => parseCommunitySubmission(nonAgentWithIdOnly)).toThrow("agent_metrics_not_allowed");

    const invalidCases: Array<[Record<string, unknown>, string?]> = [
      [makeAgentSubmission({ bundle_version: "2.0.0" }), "unsupported_suite_or_bundle_version"],
      [makeAgentSubmission({ agent_id: null }), "missing_agent_id"],
      [makeAgentSubmission({ agent_id: undefined }), "missing_agent_id"],
      [makeAgentSubmission({ agent_metrics: null }), "missing_agent_metrics"],
      [makeAgentSubmission({ agent_id: "Dima" }), "invalid_agent_id"],
      [makeAgentSubmission({ agent_id: "a".repeat(33) }), "invalid_agent_id"],
      [
        makeAgentSubmission({
          agent_id: "codex",
          agent_metrics: makeAgentMetrics({ agent_id: "dima" }),
        }),
        "inconsistent_agent_id",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({ warm_ttft_p50_ms: 1200, warm_ttft_p95_ms: 900 }),
        }),
        "invalid_warm_ttft_p95_ms",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            actual_context_min_tokens: 180000,
            actual_context_max_tokens: 120000,
          }),
        }),
        "invalid_actual_context_range",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            actual_context_min_tokens: 1000,
            actual_context_median_tokens: 999_999,
            actual_context_max_tokens: 2000,
          }),
        }),
        "invalid_actual_context_range",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            actual_context_min_tokens: 5000,
            actual_context_median_tokens: 1000,
            actual_context_max_tokens: 10000,
          }),
        }),
        "invalid_actual_context_range",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            actual_context_min_tokens: null,
            actual_context_median_tokens: 5000,
            actual_context_max_tokens: 2000,
          }),
        }),
        "invalid_actual_context_range",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            wall_time_s: 1,
            model_time_s: 5000,
          }),
        }),
        "invalid_agent_timing",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            total_tool_calls: 0,
            valid_tool_call_rate: 1.0,
            protocol_errors: 0,
          }),
        }),
        "invalid_tool_call_metrics",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            total_tool_calls: 0,
            valid_tool_call_rate: 0.25,
            protocol_errors: 2,
          }),
        }),
        "invalid_tool_call_metrics",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            decode_curve: Array.from({ length: 13 }, (_, idx) => ({
              bucket: `b${idx}`,
              min_tokens: idx * 1000,
              max_tokens: (idx + 1) * 1000,
              turns: 1,
              decode_tps_median: 40,
              warm_ttft_median_ms: 500,
            })),
          }),
        }),
        "invalid_decode_curve",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({
            decode_curve: [
              {
                bucket: "128k",
                min_tokens: 160000,
                max_tokens: 128000,
                turns: 2,
                decode_tps_median: 40,
                warm_ttft_median_ms: 500,
              },
            ],
          }),
        }),
        "invalid_decode_curve",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({ cold_prefill_tps: 0 }),
        }),
        "invalid_agent_metrics",
      ],
      [
        makeAgentSubmission({
          agent_metrics: makeAgentMetrics({ cache_hit_rate: 1.05 }),
        }),
        "invalid_agent_metrics",
      ],
      [
        makeAgentSubmission({
          agent_metrics: { ...makeAgentMetrics(), protocol_mode: "invalid_mode" },
        }),
        "invalid_agent_metrics",
      ],
      [
        makeAgentSubmission({
          agent_metrics: { ...makeAgentMetrics(), completion_status: "unknown" },
        }),
        "invalid_agent_metrics",
      ],
    ];

    for (const [sample, expectedErr] of invalidCases) {
      expect(communitySubmissionInputSchema.safeParse(sample).success).toBe(false);
      if (expectedErr) {
        expect(() => parseCommunitySubmission(sample)).toThrow(expectedErr);
      } else {
        expect(() => parseCommunitySubmission(sample)).toThrow();
      }
    }
  });
});

describe("agent-interaction official catalog parsing & summary bar", () => {
  it("parses official agent-interaction entries, tolerates malformed agent_metrics, and renders EN/ZH summary strips", () => {
    const validMetrics = makeAgentMetrics();
    const bundle = {
      catalog: {
        models: [
          {
            title: "Qwen3 Coder 30B",
            publisher: "Qwen",
            artifacts: [{ id: "qwen3-coder-30b-q4", quantization: "Q4_K_M", publisher: "Unsloth" }],
          },
        ],
      },
      evidence: {
        "qwen3-coder-30b-q4": [
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: AGENT_INTERACTION_SUITE,
            bundle_version: "1.0.0",
            scorer_version: "phase2.v3",
            reasoning_mode: "off",
            speed_metric: "decode_tps",
            speed_tps: 42.3,
            passed: 9,
            total: 10,
            pass_rate: 0.9,
            hardware_label: "Apple M4 Max 128GB",
            measured_at: "2026-12-20T00:00:00Z",
            agent_id: "dima",
            agent_metrics: validMetrics,
          },
          {
            engine: "mlx-lm",
            backends: ["metal"],
            suite: AGENT_INTERACTION_SUITE,
            bundle_version: "1.0.0",
            scorer_version: "phase2.v3",
            reasoning_mode: "off",
            speed_metric: "decode_tps",
            speed_tps: 38.0,
            passed: 8,
            total: 10,
            pass_rate: 0.8,
            hardware_label: "Apple M4 Max 128GB",
            measured_at: "2026-12-20T00:00:00Z",
            agent_id: "codex",
            agent_metrics: { bad: true },
          },
        ],
      },
    };

    const parsed = parseOfficialCatalogBundle(bundle);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.agent_id).toBe("dima");
    expect(parsed[0]?.agent_metrics?.cold_prefill_tps).toBe(485.4);
    expect(parsed[0]?.context_size).toBe(204800);
    expect(parsed[1]?.agent_id).toBe("codex");
    expect(parsed[1]?.agent_metrics).toBeNull();

    const hw = buildHardwareIndex(parsed, [], []);
    const rows = parsed.map((entry) => officialToRow(entry, hw));
    const summary = summarize(rows, []);

    const enHtml = renderToStaticMarkup(
      createElement(BenchmarksSummaryBar, {
        summary,
        suite: AGENT_INTERACTION_SUITE,
        locale: "en",
      }),
    );
    expect(CJK_RE.test(enHtml)).toBe(false);
    const $en = load(enHtml);
    expect($en("dl").length).toBe(1);
    expect($en("[data-agent-summary='true']").length).toBe(1);
    expect($en("dt").length).toBe(6);
    const enLabels = $en("dt")
      .map((_, el) => $en(el).text().trim())
      .get();
    expect(enLabels).toEqual([
      "Total Runs",
      "Models",
      "Top Cold Prefill",
      "Lowest Warm TTFT",
      "Top Long-Ctx Decode",
      "Top KV Cache Hit",
    ]);
    expect($en.text()).toContain("485");
    expect($en.text()).toContain("820");
    expect($en.text()).toContain("42.3");
    expect($en.text()).toContain("92.4%");

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarksSummaryBar, {
          summary,
          suite: AGENT_INTERACTION_SUITE,
          locale: "zh",
        }),
      ),
    );
    expect($zh("dl").length).toBe(1);
    expect($zh("dt").length).toBe(6);
    const zhLabels = $zh("dt")
      .map((_, el) => $zh(el).text().trim())
      .get();
    expect(zhLabels).toEqual([
      "收录实测",
      "覆盖模型",
      "最高冷预填充",
      "最低热首字延迟",
      "最高长上下文解码",
      "最高 KV 缓存命中",
    ]);
  });
});
