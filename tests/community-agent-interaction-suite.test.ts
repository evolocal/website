import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  buildFallbackSubmissionRows,
  DEFAULT_SUBMISSIONS_STATE,
} from "@/components/site/benchmarks-submissions-list";
import { BenchmarksTrackKpiStrip } from "@/components/site/benchmarks-track-kpi";
import {
  AGENT_INTERACTION_SUITE,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { buildUnifiedDataset } from "@/modules/community/benchmark-unified";
import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { parseOfficialCatalogBundle } from "@/modules/community/official-catalog";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

import { aggregate, submission } from "./benchmark-test-fixtures";

function makeAgentMetrics(overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: "dima", agent_version: "0.4.2", protocol_mode: "native_chat",
    scenario_id: "repo-fix-200k", context_tier: 204800,
    actual_context_min_tokens: 131072, actual_context_median_tokens: 163840, actual_context_max_tokens: 196608,
    sweet_spot_reached: true, cold_prefill_tps: 485.4, cold_ttft_s: 26.8, prefill_source: "engine",
    warm_ttft_p50_ms: 820, warm_ttft_p95_ms: 1450, incremental_prefill_tps: 1020.5,
    cache_hit_rate: 0.924, agent_prefix_stability: 0.971, decode_tps_median: 42.3,
    decode_curve: [
      { bucket: "128k", min_tokens: 131072, max_tokens: 163839, turns: 6, decode_tps_median: 48.0, warm_ttft_median_ms: 740 },
      { bucket: "160k", min_tokens: 163840, max_tokens: 196608, turns: 8, decode_tps_median: 38.4, warm_ttft_median_ms: 910 },
    ],
    primary_turns: 14, total_tool_calls: 22, valid_tool_call_rate: 0.955, protocol_errors: 1,
    compaction_count: 1, completion_status: "completed", wall_time_s: 156.4, model_time_s: 132.1, agent_overhead_s: 24.3,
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
    bundle_version: "2.0.0",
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

    const fullPassV2 = makeAgentSubmission({
      bundle_version: "2.0.0",
      passed: 12,
      total: 12,
      pass_rate: 1,
      agent_metrics: makeAgentMetrics({
        scenario_id: "agent-radix-kv-v2",
        completion_status: "completed",
      }),
    });
    expect(parseCommunitySubmission(fullPassV2)).toEqual(communitySubmissionInputSchema.parse(fullPassV2));

    const v2Payload = makeAgentSubmission({
      bundle_version: "2.0.0",
      passed: 10,
      total: 12,
      pass_rate: 10 / 12,
      agent_metrics: makeAgentMetrics({
        scenario_id: "agent-radix-kv-v2",
        completion_status: "task_failed",
      }),
    });
    const edgeV2 = parseCommunitySubmission(v2Payload);
    const zodV2 = communitySubmissionInputSchema.parse(v2Payload);
    expect(edgeV2).toEqual(zodV2);
    expect(edgeV2.bundle_version).toBe("2.0.0");
    expect(edgeV2.agent_metrics?.scenario_id).toBe("agent-radix-kv-v2");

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
        completion_status: "task_failed",
      }),
      makeAgentMetrics({
        total_tool_calls: 0,
        valid_tool_call_rate: 0,
        protocol_errors: 2,
        completion_status: "task_failed",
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
      [makeAgentSubmission({ bundle_version: "1.0.0" }), "unsupported_suite_or_bundle_version"],
      [makeAgentSubmission({ bundle_version: "1.2.3" }), "unsupported_suite_or_bundle_version"],
      [makeAgentSubmission({ bundle_version: "3.0.0" }), "unsupported_suite_or_bundle_version"],
      [makeAgentSubmission({ agent_metrics: makeAgentMetrics({ scenario_id: "agent-repo-debug-v1" }) }), "unsupported_suite_or_bundle_version"],
      [makeAgentSubmission({ agent_metrics: makeAgentMetrics({ scenario_id: " AGENT-REPO-DEBUG-V1 " }) }), "unsupported_suite_or_bundle_version"],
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
      ...(["timeout", "context_overflow", "tool_protocol_error", "engine_error", "cancelled"] as const).map(
        (status): [Record<string, unknown>, string] => [
          makeAgentSubmission({
            passed: 11, total: 12, pass_rate: 11 / 12,
            agent_metrics: makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: status }),
          }),
          "ineligible_agent_outcome",
        ],
      ),
      [
        makeAgentSubmission({
          passed: 0, total: 12, pass_rate: 0,
          agent_metrics: makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" }),
        }),
        "ineligible_agent_outcome",
      ],
      [
        makeAgentSubmission({
          passed: 0, total: 12, pass_rate: 0,
          agent_metrics: makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "completed" }),
        }),
        "ineligible_agent_outcome",
      ],
      [
        makeAgentSubmission({
          passed: null, total: null, pass_rate: null,
          agent_metrics: makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "completed" }),
        }),
        "ineligible_agent_outcome",
      ],
    ];

    for (const [sample, expectedErr] of invalidCases) {
      const zodRes = communitySubmissionInputSchema.safeParse(sample);
      expect(zodRes.success).toBe(false);
      if (expectedErr === "ineligible_agent_outcome" && !zodRes.success) {
        expect(zodRes.error.issues.some((issue) => issue.message === expectedErr)).toBe(true);
      }
      if (expectedErr) {
        expect(() => parseCommunitySubmission(sample)).toThrow(expectedErr);
      } else {
        expect(() => parseCommunitySubmission(sample)).toThrow();
      }
    }
  });
});

describe("agent-interaction official catalog parsing & summary bar", () => {
  it("parses eligible v2 official agent-interaction entries, drops v1/errored/zero-pass rows across catalog and unified dataset, and renders EN/ZH summary strips", () => {
    const validMetrics = makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "completed" });
    const partialMetrics = makeAgentMetrics({ agent_id: "codex", scenario_id: "agent-radix-kv-v2", completion_status: "task_failed", cold_prefill_tps: null, warm_ttft_p50_ms: null, decode_tps_median: null, cache_hit_rate: null });
    const timeoutMetrics = makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "timeout" });
    const zeroFailMetrics = makeAgentMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" });
    const retiredV1Metrics = makeAgentMetrics({ scenario_id: "agent-repo-debug-v1" });
    const baseEv = {
      backends: ["metal"], suite: AGENT_INTERACTION_SUITE, scorer_version: "phase2.v3",
      reasoning_mode: "off", speed_metric: "decode_tps", hardware_label: "Apple M4 Max 128GB",
      measured_at: "2026-12-20T00:00:00Z",
    };
    const bundle = {
      catalog: {
        models: [{
          title: "Qwen3 Coder 30B", publisher: "Qwen",
          artifacts: [{ id: "qwen3-coder-30b-q4", quantization: "Q4_K_M", publisher: "Unsloth" }],
        }],
      },
      evidence: {
        "qwen3-coder-30b-q4": [
          { ...baseEv, engine: "llama-cpp", bundle_version: "2.0.0", speed_tps: 42.3, passed: 12, total: 12, pass_rate: 1.0, agent_id: "dima", agent_metrics: validMetrics },
          { ...baseEv, engine: "mlx-lm", bundle_version: "2.0.0", speed_tps: 38.0, passed: 10, total: 12, pass_rate: 10 / 12, agent_id: "codex", agent_metrics: partialMetrics },
          { ...baseEv, engine: "mlx-lm", bundle_version: "2.0.0", speed_tps: 39.0, passed: 11, total: 12, pass_rate: 11 / 12, agent_id: "dima", agent_metrics: timeoutMetrics },
          { ...baseEv, engine: "mlx-lm", bundle_version: "2.0.0", speed_tps: 35.0, passed: 0, total: 12, pass_rate: 0, agent_id: "dima", agent_metrics: zeroFailMetrics },
          { ...baseEv, engine: "mlx-lm", bundle_version: "2.0.0", speed_tps: 36.0, passed: null, total: null, pass_rate: null, agent_id: "dima", agent_metrics: validMetrics },
          { ...baseEv, engine: "mlx-lm", bundle_version: "2.0.0", speed_tps: 38.0, passed: 8, total: 10, pass_rate: 0.8, agent_id: "codex", agent_metrics: { bad: true } },
          { ...baseEv, engine: "llama-cpp", bundle_version: "1.0.0", speed_tps: 55.0, passed: 5, total: 5, pass_rate: 1.0, agent_id: "dima", agent_metrics: retiredV1Metrics },
          { ...baseEv, engine: "mlx-lm", bundle_version: "2.0.0", speed_tps: 50.0, passed: 5, total: 5, pass_rate: 1.0, agent_id: "dima", agent_metrics: retiredV1Metrics },
          { ...baseEv, engine: "vllm", bundle_version: "2.0.0", speed_tps: 49.0, passed: 5, total: 5, pass_rate: 1.0, agent_id: "dima", agent_metrics: { scenario_id: "AGENT-REPO-DEBUG-V1", bad: true } },
        ],
      },
    };

    const parsed = parseOfficialCatalogBundle(bundle);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.agent_id).toBe("dima");
    expect(parsed[0]?.agent_metrics?.cold_prefill_tps).toBe(485.4);
    expect(parsed[0]?.context_size).toBe(204800);
    expect(parsed[1]?.agent_id).toBe("codex");
    expect(parsed[1]?.agent_metrics?.completion_status).toBe("task_failed");

    const retiredOfficial = { ...parsed[0]!, id: "stale-v1", bundle_version: "1.0.0" };
    const retiredOfficialScen = { ...parsed[0]!, id: "stale-scen", agent_metrics: retiredV1Metrics };
    const timeoutOfficial = { ...parsed[0]!, id: "stale-timeout", passed: 11, total: 12, pass_rate: 11 / 12, agent_metrics: timeoutMetrics };
    const zeroOfficial = { ...parsed[0]!, id: "stale-zero", passed: 0, total: 12, pass_rate: 0, agent_metrics: zeroFailMetrics };
    const rawSubs = [
      submission({ id: 1, artifact_id: "v1-sub", suite: AGENT_INTERACTION_SUITE, bundle_version: "1.0.0", agent_id: "dima", agent_metrics: retiredV1Metrics }),
      submission({ id: 2, artifact_id: "v1-scen-sub", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", agent_id: "dima", agent_metrics: retiredV1Metrics }),
      submission({ id: 3, artifact_id: "timeout-sub", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", passed: 11, total: 12, pass_rate: 11 / 12, agent_id: "dima", agent_metrics: timeoutMetrics }),
      submission({ id: 4, artifact_id: "zero-sub", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", passed: 0, total: 12, pass_rate: 0, agent_id: "dima", agent_metrics: zeroFailMetrics }),
      submission({ id: 5, artifact_id: "v2-sub", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", passed: 12, total: 12, pass_rate: 1.0, agent_id: "dima", agent_metrics: validMetrics }),
      submission({ id: 6, artifact_id: "v2-partial-sub", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", passed: 10, total: 12, pass_rate: 10 / 12, agent_id: "codex", agent_metrics: partialMetrics }),
    ];
    const dataset = buildUnifiedDataset({
      official: [...parsed, retiredOfficial, retiredOfficialScen, timeoutOfficial, zeroOfficial],
      aggregates: [
        aggregate({ artifact_id: "v1-agg", suite: AGENT_INTERACTION_SUITE, bundle_version: "1.0.0", agent_id: "dima", scenario_id: "agent-repo-debug-v1", median_agent_metrics: retiredV1Metrics }),
        aggregate({ artifact_id: "v1-scen-agg", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", agent_id: "dima", scenario_id: "agent-repo-debug-v1", median_agent_metrics: retiredV1Metrics }),
        aggregate({ artifact_id: "timeout-agg", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", agent_id: "dima", scenario_id: "agent-radix-kv-v2", median_pass_rate: 11 / 12, median_agent_metrics: timeoutMetrics }),
        aggregate({ artifact_id: "zero-agg", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", agent_id: "dima", scenario_id: "agent-radix-kv-v2", median_pass_rate: 0, median_agent_metrics: zeroFailMetrics }),
        aggregate({ artifact_id: "v2-agg", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", agent_id: "dima", scenario_id: "agent-radix-kv-v2", median_pass_rate: 1.0, median_agent_metrics: validMetrics }),
        aggregate({ artifact_id: "v2-partial-agg", suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", agent_id: "codex", scenario_id: "agent-radix-kv-v2", median_pass_rate: 10 / 12, median_agent_metrics: partialMetrics }),
      ],
      submissions: rawSubs,
      artifactMeta: {},
    });
    expect(dataset.officialByTrack.agent).toHaveLength(2);
    expect(dataset.communityByTrack.agent.map((r) => r.artifactId)).toEqual(["v2-agg", "v2-partial-agg"]);
    expect(dataset.unifiedByTrack.agent).toHaveLength(4);
    expect(dataset.submissions.map((r) => r.artifactId)).toEqual(["v2-sub", "v2-partial-sub"]);
    const fallbackSubs = buildFallbackSubmissionRows({
      official: parsed, submissions: rawSubs, meta: {}, activePolicy: null, state: DEFAULT_SUBMISSIONS_STATE, deferredQuery: "",
    });
    expect(fallbackSubs.rows.map((r) => r.artifactId)).toEqual(["v2-sub", "v2-partial-sub"]);

    const enHtml = renderToStaticMarkup(
      createElement(BenchmarksTrackKpiStrip, { track: "agent", rows: dataset.officialByTrack.agent, locale: "en" }),
    );
    expect(/[\u4e00-\u9fff]/.test(enHtml)).toBe(false);
    const $en = load(enHtml);
    expect($en("dd").map((_, el) => $en(el).text().trim()).get()).toEqual(["485tok/s", "820 ms", "42.3tok/s", "92.4%"]);

    const zhHtml = renderToStaticMarkup(
      createElement(BenchmarksTrackKpiStrip, { track: "agent", rows: dataset.officialByTrack.agent, locale: "zh" }),
    );
    const $zh = load(zhHtml);
    expect($zh.text()).toContain("820 ms");
    expect($zh.text()).toContain("92.4%");
    expect($zh("dd").map((_, el) => $zh(el).text().trim()).get()).toEqual(["485tok/s", "820 ms", "42.3tok/s", "92.4%"]);
  });
});
