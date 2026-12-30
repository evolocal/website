import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  AGENT_COMPLETION_STATUSES, computeDecodeDecay, formatCompactTokens, formatContextDepthRange,
  parseStrictAgentMetrics, type AgentDecodeCurvePoint,
} from "@/modules/community/agent-interaction";
import { aggregateToRow, officialToRow, submissionToRow } from "@/modules/community/benchmark-adapters";
import { compareRows, memoryFootprint, sortRows } from "@/modules/community/benchmark-filter-sort";
import { buildHardwareIndex } from "@/modules/community/benchmark-hardware";
import { summarize } from "@/modules/community/benchmark-summary";
import type { BenchmarkRow, SortDir } from "@/modules/community/benchmark-types";
import {
  communitySubmissionInputSchema, type PublicBenchmarkSubmission, type PublicCommunityAggregate,
} from "@/modules/community/contracts";
import {
  buildInferYardDeepLink, formatLaunchCommand, resolveEngineCommandPrefix,
} from "@/modules/community/launch-config";
import {
  isCredentialToken, isSecretLaunchKey, parseStrictLaunchConfig, type LaunchConfigRecord,
} from "@/modules/community/launch-config-parse";
import {
  formatBytes, formatContext, formatLatency, formatResourceSummary,
} from "@/modules/community/metric-format";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";
import {
  normalizeCategoryScoresDisplay, osOpsPassRate, parseCategoryScores, toCategoryScoresDisplay,
} from "@/modules/community/os-ops";
import { parseAgentMetrics as parseEdgeAgentMetrics } from "../../supabase/functions/inferyard-submit/agent-metrics";
import { parseLaunchConfig as parseEdgeLaunchConfig } from "../../supabase/functions/inferyard-submit/launch-config";

const EMPTY_HW = buildHardwareIndex([], [], []);

function baseAgentMetrics(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    agent_id: "dima", agent_version: "0.4.2", protocol_mode: "native_chat",
    scenario_id: "repo-fix-128k", context_tier: 131072, actual_context_min_tokens: 32768,
    actual_context_median_tokens: 65536, actual_context_max_tokens: 98304,
    sweet_spot_reached: true, cold_prefill_tps: 800, cold_ttft_s: 2.0, prefill_source: "engine",
    warm_ttft_p50_ms: 150, warm_ttft_p95_ms: 300, incremental_prefill_tps: 600,
    cache_hit_rate: 0.75, agent_prefix_stability: 0.9, decode_tps_median: 45, decode_curve: [],
    primary_turns: 4, total_tool_calls: 6, valid_tool_call_rate: 0.9, protocol_errors: 0,
    compaction_count: 0, completion_status: "completed", wall_time_s: 30, model_time_s: 20,
    agent_overhead_s: 10, ...overrides,
  };
}

function makeRow(key: string, overrides: Partial<BenchmarkRow> = {}): BenchmarkRow {
  return {
    key, artifactId: "model-a",
    meta: { title: "Model A", quantization: "Q4_K_M", model_publisher: "acme", artifact_publisher: "", sources: [] },
    hardwareKey: "apple-m4-max-64gb", hardwareLabel: "Apple M4 Max 64GB", engine: "llama-cpp",
    backend: "metal", suite: "zh-core", bundleVersion: "3.1.0", scorerVersion: "phase2.v3",
    reasoningMode: "off", passRate: 0.9, passed: 90, total: 100, categoryScores: null,
    speed: 50, speedMetric: "decode_tps", speedRange: null, decodeTps: 50, outputTps: null,
    peakMemBytes: 16_000_000_000, peakGpuMemBytes: null, latencyP50Ms: 120, latencyP95Ms: 240,
    contextSize: 8192, launchConfig: null, agentId: null, agentMetrics: null,
    date: "2026-11-01T00:00:00Z", submitter: null, submitterAvatarUrl: null,
    sampleCount: null, contributorCount: null, ...overrides,
  };
}

function expectBothThrow(payload: unknown, code: string) {
  expect(() => parseStrictAgentMetrics(payload)).toThrow(code);
  expect(() => parseEdgeAgentMetrics(payload)).toThrow(code);
}

describe("WEB-92-11: agent metrics cross-field checks, decode decay permutation invariance, and token formatting", () => {
  it("enforces Web and Edge parity on context median bounds, zero-tool-call rate, and model vs wall time", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 10, max: 100_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 1, max: 10_000 }),
        fc.boolean(),
        (minTok, span, delta, below) => {
          const maxTok = minTok + span;
          const badMedian = below ? Math.max(0, minTok - delta) : maxTok + delta;
          if (badMedian >= minTok && badMedian <= maxTok) return;
          expectBothThrow(
            baseAgentMetrics({
              actual_context_min_tokens: minTok,
              actual_context_median_tokens: badMedian,
              actual_context_max_tokens: maxTok,
            }),
            "invalid_actual_context_range",
          );
        },
      ),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(fc.double({ min: 0.001, max: 1, noNaN: true, noDefaultInfinity: true }), (rate) => {
        expectBothThrow(
          baseAgentMetrics({ total_tool_calls: 0, valid_tool_call_rate: rate, protocol_errors: 0 }),
          "invalid_tool_call_metrics",
        );
      }),
      { numRuns: 80 },
    );

    await fc.assert(
      fc.property(
        fc.double({ min: 0, max: 10_000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.01, max: 10_000, noNaN: true, noDefaultInfinity: true }),
        (wallS, extraS) => {
          expectBothThrow(baseAgentMetrics({ wall_time_s: wallS, model_time_s: wallS + extraS }), "invalid_agent_timing");
        },
      ),
      { numRuns: 80 },
    );
  });

  it("keeps computeDecodeDecay invariant under arbitrary permutations and formats zero/invalid tokens cleanly", async () => {
    const arbPointList = fc
      .uniqueArray(fc.integer({ min: 0, max: 200_000 }), { minLength: 2, maxLength: 8 })
      .chain((mins) => {
        const sortedMins = [...mins].sort((a, b) => a - b);
        return fc.tuple(
          fc.constant(sortedMins),
          fc.array(fc.double({ min: 1, max: 500, noNaN: true, noDefaultInfinity: true }), { minLength: sortedMins.length, maxLength: sortedMins.length }),
          fc.array(fc.integer({ min: 0, max: 10_000 }), { minLength: sortedMins.length, maxLength: sortedMins.length }),
        );
      });

    await fc.assert(
      fc.property(arbPointList, ([sortedMins, speeds, permKeys]) => {
        const sortedCurve: AgentDecodeCurvePoint[] = sortedMins.map((minTok, idx) => ({
          bucket: `b-${idx}`, min_tokens: minTok, max_tokens: minTok + 1024, turns: 2,
          decode_tps_median: speeds[idx]!, warm_ttft_median_ms: 100,
        }));
        const permuted = sortedCurve
          .map((pt, idx) => ({ pt, k: permKeys[idx]! }))
          .sort((a, b) => a.k - b.k)
          .map((x) => x.pt);

        const expected = computeDecodeDecay(sortedCurve);
        const actual = computeDecodeDecay(permuted);
        expect(actual).toEqual(expected);
        expect(actual?.firstBucket).toBe("b-0");
        expect(actual?.lastBucket).toBe(`b-${sortedMins.length - 1}`);
      }),
      { numRuns: 100 },
    );

    expect(formatCompactTokens(0)).toBe("0");
    await fc.assert(
      fc.property(
        fc.oneof(
          fc.double({ min: -1e9, max: -1e-6, noNaN: true }),
          fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY),
          fc.constant(Number.NEGATIVE_INFINITY), fc.constant(null), fc.constant(undefined),
        ),
        (bad) => {
          expect(formatCompactTokens(bad)).toBe("—");
          expect(
            formatContextDepthRange({
              actual_context_min_tokens: bad as number | null,
              actual_context_median_tokens: null,
              actual_context_max_tokens: 8192,
            }),
          ).toBe("8K");
        },
      ),
      { numRuns: 80 },
    );
  });
});

describe("WEB-109-01: zero tool calls with positive protocol_errors accepted with Web and Edge parity", () => {
  it("accepts total_tool_calls === 0 with arbitrary protocol_errors in both Web and Edge parsers", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.constantFrom(null, 0),
        fc.constantFrom(...AGENT_COMPLETION_STATUSES),
        (protocolErrors, validRate, status) => {
          const payload = baseAgentMetrics({
            total_tool_calls: 0, valid_tool_call_rate: validRate,
            protocol_errors: protocolErrors, completion_status: status,
          });
          const web = parseStrictAgentMetrics(payload);
          const edge = parseEdgeAgentMetrics(payload);
          expect(web).not.toBeNull();
          expect(edge).toEqual(web);
          expect(web?.total_tool_calls).toBe(0);
          expect(web?.protocol_errors).toBe(protocolErrors);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("WEB-92-12: os-ops consistency, metric-format, sort/summary NaN safety, and contracts NUL rejection", () => {
  const arbBadNonNeg = fc.oneof(
    fc.double({ min: -1e9, max: -0.001, noNaN: true }),
    fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY), fc.constant(Number.NEGATIVE_INFINITY),
  );

  it("drops contradictory os-ops pass_rate and rejects out-of-range rates and negative metrics", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
        (total, rawPassed, rate) => {
          const passed = rawPassed % (total + 1);
          if (Math.abs(rate - passed / total) <= 2e-4) return;
          const raw = { os_linux: { passed, total, pass_rate: rate } };
          expect(parseCategoryScores(raw)).toBeNull();
          expect(toCategoryScoresDisplay(raw)?.os_linux).toEqual({ passed: null, total: null, passRate: rate });
          expect(normalizeCategoryScoresDisplay(raw)?.os_linux).toEqual({ passed: null, total: null, passRate: rate });
        },
      ),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(
        fc.oneof(arbBadNonNeg, fc.double({ min: 1.0001, max: 1000, noNaN: true, noDefaultInfinity: true })),
        (badRate) => {
          expect(osOpsPassRate({ os_linux: { passed: null, total: null, passRate: badRate } }, "os_linux")).toBeNull();
        },
      ),
      { numRuns: 80 },
    );

    await fc.assert(
      fc.property(arbBadNonNeg, arbBadNonNeg, (a, b) => {
        expect(formatBytes(a)).toBe("—");
        expect(formatLatency(a)).toBe("—");
        expect(formatContext(a)).toBeNull();
        expect(formatResourceSummary({ peak_mem_bytes: a, peak_gpu_mem_bytes: b })).toBe("—");
        expect(memoryFootprint(makeRow("bad", { peakMemBytes: a, peakGpuMemBytes: b }))).toBeNull();
      }),
      { numRuns: 80 },
    );
    expect(formatContext(0)).toBeNull();
  });

  it("handles NaN/Infinity/negative values in memoryFootprint, sortRows, summarize, and adapters", async () => {
    const arbMaybeBad = fc.oneof(
      fc.constant(null), fc.constant(Number.NaN),
      fc.constant(Number.POSITIVE_INFINITY), fc.constant(Number.NEGATIVE_INFINITY),
      fc.double({ min: -100, max: -0.1, noNaN: true }),
      fc.double({ min: 0.01, max: 1, noNaN: true, noDefaultInfinity: true }),
    );

    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            passRate: arbMaybeBad, speed: arbMaybeBad, latencyP50Ms: arbMaybeBad,
            peakMemBytes: arbMaybeBad, peakGpuMemBytes: arbMaybeBad,
            sampleCount: fc.oneof(fc.constant(null), fc.constant(Number.NaN), fc.integer({ min: -5, max: 10 })),
          }),
          { minLength: 2, maxLength: 10 },
        ),
        fc.constantFrom("pass_rate" as const, "speed" as const, "memory" as const, "latency" as const),
        fc.constantFrom("asc" as SortDir, "desc" as SortDir),
        (specs, key, dir) => {
          const rows = specs.map((s, idx) => makeRow(`r-${idx}`, s));
          const sorted = sortRows(rows, { key, dir });
          const cmp = compareRows({ key, dir });
          for (let i = 0; i < sorted.length; i++) {
            expect(cmp(sorted[i]!, sorted[i]!)).toBe(0);
            for (let j = i + 1; j < sorted.length; j++) {
              expect(Math.sign(cmp(sorted[i]!, sorted[j]!))).toBe(-Math.sign(cmp(sorted[j]!, sorted[i]!)));
            }
          }
          let seenInvalid = false;
          for (const row of sorted) {
            const v = key === "pass_rate" ? row.passRate : key === "speed" ? row.speed : key === "latency" ? row.latencyP50Ms : memoryFootprint(row);
            if (typeof v !== "number" || !Number.isFinite(v)) seenInvalid = true;
            else expect(seenInvalid).toBe(false);
          }

          const summary = summarize(null, rows);
          if (summary.bestPass) {
            expect(summary.bestPass.rate).toBeGreaterThanOrEqual(0);
            expect(summary.bestPass.rate).toBeLessThanOrEqual(1);
          }
          if (summary.bestSpeed) expect(summary.bestSpeed.tps).toBeGreaterThanOrEqual(0);
          if (summary.bestLatency) expect(summary.bestLatency.ms).toBeGreaterThanOrEqual(0);
          if (summary.lowestMemory) expect(summary.lowestMemory.bytes).toBeGreaterThan(0);
          expect(Number.isInteger(summary.totalRuns)).toBe(true);
          expect(summary.totalRuns!).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(fc.constantFrom(0, -1, -8192, Number.NaN, Number.POSITIVE_INFINITY), (badCtx) => {
        const off = officialToRow({
          id: "o1", artifact_id: "m", model_title: "M", quantization: "Q4", model_publisher: "p",
          artifact_publisher: "", sources: [], hardware_label: "Apple M4 Max 64GB", engine: "strata",
          backend: "metal", suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3",
          reasoning_mode: "off", speed_metric: "decode_tps", speed_tps: 40, passed: 9, total: 10,
          pass_rate: 0.9, peak_mem_bytes: null, peak_gpu_mem_bytes: null, decode_tps: 40, output_tps: null,
          latency_p50_ms: null, latency_p95_ms: null, context_size: badCtx, measured_at: "2026-11-01T00:00:00Z",
        } as OfficialBenchmarkEntry, EMPTY_HW);
        expect(off.contextSize).toBeNull();

        const sub = submissionToRow({
          id: 1, artifact_id: "m", engine: "strata", backend: "metal", suite: "zh-core",
          bundle_version: "3.1.0", scorer_version: "phase2.v3", reasoning_mode: "off",
          speed_metric: "decode_tps", speed_tps: 40, passed: 9, total: 10, pass_rate: 0.9,
          peak_mem_bytes: null, peak_gpu_mem_bytes: null, decode_tps: null, output_tps: null,
          latency_p50_ms: null, latency_p95_ms: null, context_size: badCtx,
          hardware_label: "Apple M4 Max 64GB", hardware_class: "apple-m4-max-64gb",
          visibility: "public", submitter_login: "alice", submitter_avatar_url: null,
          verified_at: "2026-11-01T00:00:00Z", created_at: "2026-11-01T00:00:00Z",
        } as PublicBenchmarkSubmission, undefined, EMPTY_HW);
        expect(sub.contextSize).toBeNull();

        const agg = aggregateToRow({
          artifact_id: "m", hardware_class: "apple-m4-max-64gb", engine: "strata", backend: "metal",
          suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3", reasoning_mode: "off",
          speed_metric: "decode_tps", median_tps: 40, p25_tps: badCtx === 0 ? -1 : badCtx, p75_tps: 45,
          median_pass_rate: 0.9, sample_count: 5, contributor_count: 2, updated_at: "2026-11-01T00:00:00Z",
          median_peak_mem_bytes: null, median_peak_gpu_mem_bytes: null, median_latency_p50_ms: null,
        } as PublicCommunityAggregate, undefined, EMPTY_HW);
        expect(agg.speedRange).toBeNull();
      }),
      { numRuns: 30 },
    );
  });

  it("rejects NUL bytes in any communitySubmissionInputSchema text field", async () => {
    const validBase: Record<string, unknown> = {
      schema_version: "community-submission.v1", source_manifest_sha256: "a".repeat(64),
      artifact_id: "qwen3-32b", engine: "strata", backend: "metal", suite: "zh-core",
      bundle_version: "3.1.0", scorer_version: "phase2.v3", reasoning_mode: "off",
      speed_metric: "decode_tps", speed_tps: 48.2, passed: 54, total: 60, pass_rate: 0.9,
      peak_mem_bytes: 20_000_000_000, hardware_label: "Apple M4 Max 64GB", hardware_class: "apple-m4-max-64gb",
    };
    await fc.assert(
      fc.property(
        fc.constantFrom("artifact_id", "model_source_ref", "model_title", "model_quantization", "model_publisher", "suite", "bundle_version", "hardware_label", "note"),
        fc.stringMatching(/^[a-z0-9]{1,8}$/),
        (field, suffix) => {
          const baseVal = typeof validBase[field] === "string" ? (validBase[field] as string) : "val";
          const mutated = { ...validBase, [field]: `${baseVal}\u0000${suffix}` };
          expect(communitySubmissionInputSchema.safeParse(mutated).success).toBe(false);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("WEB-92-13: TOKENIZER allowlist, launch command alias dedup, and deep link sanitization", () => {
  it("allows TOKENIZER keys while still rejecting TOKEN keys in Web and Edge", async () => {
    const arbPart = fc
      .constantFrom("VLLM_", "STRATA_", "FAST_", "MODEL_", "")
      .chain((pre) => fc.constantFrom("", "_MODE", "_THREADS", "_POOL", "_CACHE").map((suf) => ({ pre, suf })));

    await fc.assert(
      fc.property(arbPart, ({ pre, suf }) => {
        const tokKey = `${pre}TOKENIZER${suf}`;
        const secretKey = `${pre}TOKEN${suf}`;
        expect(isSecretLaunchKey(tokKey)).toBe(false);
        expect(isSecretLaunchKey(secretKey)).toBe(true);
        expect(isCredentialToken(`--${tokKey.toLowerCase().replace(/_/g, "-")}`)).toBe(false);
        expect(isCredentialToken(`--${secretKey.toLowerCase().replace(/_/g, "-")}`)).toBe(true);

        const webOk = parseStrictLaunchConfig({ env: { [tokKey]: "fast" } });
        expect(webOk).toEqual({ env: { [tokKey]: "fast" } });
        expect(parseEdgeLaunchConfig({ launch_config: { env: { [tokKey]: "fast" } } })).toEqual(webOk);
        expect(() => parseStrictLaunchConfig({ env: { [secretKey]: "abc" } })).toThrow("launch_config_credentials_forbidden");
        expect(() => parseEdgeLaunchConfig({ launch_config: { env: { [secretKey]: "abc" } } })).toThrow("launch_config_credentials_forbidden");
      }),
      { numRuns: 80 },
    );
  });

  it("deduplicates canonical flags when short aliases exist and strips credentials/paths in deep links", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1024, max: 131_072 }),
        fc.integer({ min: 0, max: 99 }),
        fc.integer({ min: 1, max: 64 }),
        fc.constantFrom(["-c", "8192"], ["-c=8192"], ["--context-length", "8192"]),
        fc.constantFrom(["-ngl", "99"], ["-ngl=99"], ["--gpu-layers", "99"]),
        fc.constantFrom(["-t", "8"], ["-t=8"]),
        (ctx, ngl, threads, ctxArg, nglArg, tArg) => {
          const cmd = formatLaunchCommand(
            { context_size: ctx, gpu_layers: ngl, threads, startup_args: [...ctxArg, ...nglArg, ...tArg] },
            { engine: "llama-cpp" },
          );
          expect(cmd).not.toBeNull();
          expect(cmd).not.toContain("--ctx-size");
          expect(cmd).not.toContain("--n-gpu-layers");
          expect(cmd).not.toContain("--threads");
          const splashCmd = formatLaunchCommand({ context_size: ctx, startup_args: ["--max-ctx", "8192"] }, { engine: "splash" });
          expect(splashCmd).not.toContain("--max-context");
        },
      ),
      { numRuns: 80 },
    );

    await fc.assert(
      fc.property(
        fc.constantFrom("sk-live-secret123", "ghp_1234567890abcdefghij", "hf_secretToken123456"),
        fc.constantFrom("/Users/alice/model.gguf", "~/models/a.gguf", "../secret.bin", "C:\\models\\x.gguf"),
        (secret, localPath) => {
          const rawConfig: LaunchConfigRecord = {
            startup_args: ["--flash-attn", "--api-key=secretval", secret, localPath],
            env: { SAFE_OPT: "1", OPENAI_API_KEY: secret, BAD_DIR: localPath },
            request_params: { temp: 0.7, api_token: secret },
          };
          const url = buildInferYardDeepLink({ artifactId: "qwen3-32b", engine: "llama-cpp", launchConfig: rawConfig });
          expect(url).not.toBeNull();
          const decoded = decodeURIComponent(url!);
          expect(decoded).not.toContain(secret);
          expect(decoded).not.toContain("secretval");
          expect(decoded).not.toContain("OPENAI_API_KEY");
          expect(decoded).not.toContain("api_token");
          expect(decoded).not.toContain(localPath);
          expect(decoded).toContain("arg=--flash-attn");
          expect(decoded).toContain("env=SAFE_OPT=1");
          expect(decoded).toContain("req_param=temp=0.7");
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("WEB-73-01: resolveEngineCommandPrefix prototype-key safety and ninfer --max-context", () => {
  it("handles Object.prototype keys and arbitrary engine names safely without throwing", async () => {
    const arbProtoKey = fc.constantFrom(
      "constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf",
      "propertyIsEnumerable", "toLocaleString", "__proto__", "__defineGetter__", "__lookupGetter__",
    );
    await fc.assert(
      fc.property(
        fc.oneof(arbProtoKey, fc.stringMatching(/^[A-Za-z0-9._-]{1,24}$/)),
        fc.integer({ min: 1, max: 262_144 }),
        (engine, ctx) => {
          const resolved = resolveEngineCommandPrefix(engine);
          expect(resolved).not.toBeNull();
          expect(typeof resolved!.canonicalId).toBe("string");
          expect(Array.isArray(resolved!.prefix)).toBe(true);
          expect(resolved!.prefix.length).toBeGreaterThanOrEqual(1);
          for (const token of resolved!.prefix) expect(typeof token).toBe("string");
          expect(typeof formatLaunchCommand({ context_size: ctx }, { engine })).toBe("string");
        },
      ),
      { numRuns: 100 },
    );
  });

  it("emits --max-context for ninfer with any positive context size", async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom("ninfer", "NINFER", "  ninfer  "),
        fc.integer({ min: 1, max: 2_000_000 }),
        (engine, ctx) => {
          expect(formatLaunchCommand({ context_size: ctx }, { engine })).toBe(`ninfer-serve <model> --max-context ${ctx}`);
          expect(formatLaunchCommand(null, { engine, contextSize: ctx })).toBe(`ninfer-serve <model> --max-context ${ctx}`);
        },
      ),
      { numRuns: 80 },
    );
  });
});
