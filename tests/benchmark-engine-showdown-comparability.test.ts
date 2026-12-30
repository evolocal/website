import { describe, expect, it } from "vitest";

import { buildHardwareProfiles } from "@/modules/community/benchmark-entities";
import { buildUnifiedDataset } from "@/modules/community/benchmark-unified";
import { aggregate, official } from "./benchmark-test-fixtures";

describe("buildHardwareProfiles engine showdown comparability and quality floor", () => {
  it("excludes sub-floor broken engines and unscored runs from winning fastest in engineShowdown", () => {
    const dataset = buildUnifiedDataset({
      official: [
        official({
          id: "splash-core",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "splash",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "decode_tps",
          speed_tps: 120,
          decode_tps: 120,
          pass_rate: 0.95,
          passed: 114,
          total: 120,
        }),
        official({
          id: "llama-core",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "decode_tps",
          speed_tps: 65,
          decode_tps: 65,
          pass_rate: 0.95,
          passed: 114,
          total: 120,
        }),
        official({
          id: "broken-gibberish",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "broken-engine",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "decode_tps",
          speed_tps: 400,
          decode_tps: 400,
          pass_rate: 0,
          passed: 0,
          total: 120,
        }),
        official({
          id: "unscored-engine",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "unscored-engine",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "decode_tps",
          speed_tps: 500,
          decode_tps: 500,
          pass_rate: null,
          passed: null,
          total: null,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });

    const profile = buildHardwareProfiles(dataset).find((p) => p.key === "apple-m5-pro-64gb");
    expect(profile).toBeDefined();
    expect(profile?.engineShowdown.map((item) => item.engine)).toEqual(["splash", "llama-cpp"]);
    expect(profile?.engineShowdown[0]?.isFastest).toBe(true);
    expect(profile?.engineShowdown[1]?.isFastest).toBe(false);
  });

  it("compares engines on matching suite, context size, reasoning mode, and speed metric instead of mixing tracks", () => {
    const dataset = buildUnifiedDataset({
      official: [
        official({
          id: "splash-core-8k-decode",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "splash",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          reasoning_mode: "on",
          speed_metric: "decode_tps",
          speed_tps: 210.99,
          decode_tps: 210.99,
          pass_rate: 0.95,
          passed: 114,
          total: 120,
        }),
        official({
          id: "strata-core-8k-decode",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "strata",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          reasoning_mode: "on",
          speed_metric: "decode_tps",
          speed_tps: 65,
          decode_tps: 65,
          pass_rate: 0.95,
          passed: 114,
          total: 120,
        }),
        official({
          id: "strata-osops-32k-decode",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "strata",
          backend: "metal",
          suite: "zh-os-ops",
          context_size: 32768,
          reasoning_mode: "on",
          speed_metric: "decode_tps",
          speed_tps: 80.33,
          decode_tps: 80.33,
          pass_rate: 0.9,
          passed: 27,
          total: 30,
        }),
        official({
          id: "llama-core-8k-output",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          reasoning_mode: "on",
          speed_metric: "output_tps",
          speed_tps: 69.02,
          decode_tps: null,
          output_tps: 69.02,
          pass_rate: 0.95,
          passed: 114,
          total: 120,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });

    const profile = buildHardwareProfiles(dataset).find((p) => p.key === "apple-m5-pro-64gb");
    expect(profile).toBeDefined();
    const showdown = profile?.engineShowdown ?? [];
    expect(showdown).toHaveLength(2);

    const suites = new Set(showdown.map((item) => item.row.suite));
    const metrics = new Set(showdown.map((item) => item.row.speedMetric));
    const contexts = new Set(showdown.map((item) => item.row.contextSize));
    expect(suites.size).toBe(1);
    expect(metrics.size).toBe(1);
    expect(contexts.size).toBe(1);

    const strata = showdown.find((item) => item.engine === "strata");
    expect(strata?.row.suite).toBe("zh-core");
    expect(strata?.speed).toBe(65);
  });

  it("suppresses engineShowdown when two engines only exist across incompatible reasoning modes or agent context tiers", () => {
    const dataset = buildUnifiedDataset({
      official: [
        official({
          id: "mlx-reason-on",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "mlx-lm",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          reasoning_mode: "on",
          speed_metric: "decode_tps",
          speed_tps: 100,
          pass_rate: 0.95,
        }),
        official({
          id: "llama-reason-off",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4 35B",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 110,
          pass_rate: 0.95,
        }),
        official({
          id: "agent-tier-128k",
          artifact_id: "qwen4-agent",
          model_title: "Qwen4 Agent",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "mlx-lm",
          backend: "metal",
          suite: "agent-interaction",
          bundle_version: "1.0.0",
          context_size: 262144,
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 60,
          pass_rate: 0.9,
          agent_id: "dima",
          agent_metrics: {
            agent_id: "dima",
            agent_version: "0.4.2",
            protocol_mode: "native_chat",
            scenario_id: "repo-fix-128k",
            context_tier: 131072,
            actual_context_min_tokens: 100000,
            actual_context_median_tokens: 110000,
            actual_context_max_tokens: 120000,
            sweet_spot_reached: true,
            cold_prefill_tps: 400,
            cold_ttft_s: 20,
            prefill_source: "engine",
            warm_ttft_p50_ms: 500,
            warm_ttft_p95_ms: 900,
            incremental_prefill_tps: null,
            cache_hit_rate: 0.9,
            agent_prefix_stability: 0.95,
            decode_tps_median: 60,
            decode_curve: [],
            primary_turns: 10,
            total_tool_calls: 10,
            valid_tool_call_rate: 1,
            protocol_errors: 0,
            compaction_count: 0,
            completion_status: "completed",
            wall_time_s: 100,
            model_time_s: 80,
            agent_overhead_s: 20,
          },
        }),
        official({
          id: "agent-tier-256k",
          artifact_id: "qwen4-agent",
          model_title: "Qwen4 Agent",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "agent-interaction",
          bundle_version: "1.0.0",
          context_size: 262144,
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 35,
          pass_rate: 0.9,
          agent_id: "dima",
          agent_metrics: {
            agent_id: "dima",
            agent_version: "0.4.2",
            protocol_mode: "native_chat",
            scenario_id: "repo-fix-256k",
            context_tier: 262144,
            actual_context_min_tokens: 200000,
            actual_context_median_tokens: 220000,
            actual_context_max_tokens: 240000,
            sweet_spot_reached: true,
            cold_prefill_tps: 300,
            cold_ttft_s: 40,
            prefill_source: "engine",
            warm_ttft_p50_ms: 800,
            warm_ttft_p95_ms: 1400,
            incremental_prefill_tps: null,
            cache_hit_rate: 0.85,
            agent_prefix_stability: 0.9,
            decode_tps_median: 35,
            decode_curve: [],
            primary_turns: 10,
            total_tool_calls: 10,
            valid_tool_call_rate: 1,
            protocol_errors: 0,
            compaction_count: 0,
            completion_status: "completed",
            wall_time_s: 140,
            model_time_s: 110,
            agent_overhead_s: 30,
          },
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });

    const profile = buildHardwareProfiles(dataset).find((p) => p.key === "apple-m5-pro-64gb");
    expect(profile).toBeDefined();
    expect(profile?.engineShowdown).toEqual([]);
    expect(profile?.engineShowdownModel).toBeNull();
  });

  it("prefers core track and decode_tps deterministically when multiple comparable cohorts tie on engine count", () => {
    const dataset = buildUnifiedDataset({
      official: [
        official({
          id: "osops-a",
          artifact_id: "aaa-model",
          model_title: "AAA Model",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "splash",
          backend: "metal",
          suite: "zh-os-ops",
          context_size: 32768,
          speed_metric: "decode_tps",
          speed_tps: 90,
          pass_rate: 0.9,
        }),
        official({
          id: "osops-b",
          artifact_id: "aaa-model",
          model_title: "AAA Model",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-os-ops",
          context_size: 32768,
          speed_metric: "decode_tps",
          speed_tps: 60,
          pass_rate: 0.9,
        }),
        official({
          id: "core-output-a",
          artifact_id: "bbb-model",
          model_title: "BBB Model",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "splash",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "output_tps",
          speed_tps: 95,
          decode_tps: null,
          output_tps: 95,
          pass_rate: 0.92,
        }),
        official({
          id: "core-output-b",
          artifact_id: "bbb-model",
          model_title: "BBB Model",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "output_tps",
          speed_tps: 65,
          decode_tps: null,
          output_tps: 65,
          pass_rate: 0.92,
        }),
        official({
          id: "core-decode-a",
          artifact_id: "zzz-model",
          model_title: "ZZZ Model",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "splash",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "decode_tps",
          speed_tps: 110,
          pass_rate: 0.94,
        }),
        official({
          id: "core-decode-b",
          artifact_id: "zzz-model",
          model_title: "ZZZ Model",
          hardware_label: "Apple M5 Pro 64GB",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          context_size: 8192,
          speed_metric: "decode_tps",
          speed_tps: 70,
          pass_rate: 0.94,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });

    const profile = buildHardwareProfiles(dataset).find((p) => p.key === "apple-m5-pro-64gb");
    expect(profile?.engineShowdownModel).toBe("ZZZ Model");
    expect(profile?.engineShowdown.map((item) => item.engine)).toEqual(["splash", "llama-cpp"]);
    expect(profile?.engineShowdown.every((item) => item.row.track === "core")).toBe(true);
    expect(profile?.engineShowdown.every((item) => item.row.speedMetric === "decode_tps")).toBe(
      true,
    );
  });

  it("skips community aggregates without resolved context while keeping community cohorts with matching explicit context", () => {
    const unknownContextDataset = buildUnifiedDataset({
      official: [],
      aggregates: [
        aggregate({
          artifact_id: "qwen3-32b",
          hardware_class: "apple-m4-max-128g",
          engine: "mlx-lm",
          suite: "zh-core",
          median_tps: 52,
          median_pass_rate: 0.9,
          recommended_launch_config: null,
        }),
        aggregate({
          artifact_id: "qwen3-32b",
          hardware_class: "apple-m4-max-128g",
          engine: "llama-cpp",
          suite: "zh-core",
          median_tps: 41,
          median_pass_rate: 0.9,
          recommended_launch_config: null,
        }),
      ],
      submissions: [],
      artifactMeta: {},
    });
    const unknownProfile = buildHardwareProfiles(unknownContextDataset).find(
      (p) => p.key === "apple-m4-max-128g",
    );
    expect(unknownProfile?.engineShowdown).toEqual([]);
    expect(unknownProfile?.engineShowdownModel).toBeNull();

    const matchedContextDataset = buildUnifiedDataset({
      official: [],
      aggregates: [
        aggregate({
          artifact_id: "qwen3-32b",
          hardware_class: "apple-m4-max-128g",
          engine: "mlx-lm",
          suite: "zh-core",
          median_tps: 52,
          median_pass_rate: 0.9,
          recommended_launch_config: { context_size: 8192 },
        }),
        aggregate({
          artifact_id: "qwen3-32b",
          hardware_class: "apple-m4-max-128g",
          engine: "llama-cpp",
          suite: "zh-core",
          median_tps: 41,
          median_pass_rate: 0.9,
          recommended_launch_config: { context_size: 8192 },
        }),
      ],
      submissions: [],
      artifactMeta: {},
    });
    const matchedProfile = buildHardwareProfiles(matchedContextDataset).find(
      (p) => p.key === "apple-m4-max-128g",
    );
    expect(matchedProfile?.engineShowdown.map((item) => item.engine)).toEqual([
      "mlx-lm",
      "llama-cpp",
    ]);
  });
});
