import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { aggregateToRow, submissionToRow } from "@/modules/community/benchmark-adapters";
import { buildHardwareProfiles } from "@/modules/community/benchmark-entities";
import { buildHardwareIndex } from "@/modules/community/benchmark-hardware";
import {
  classifyHardware, HARDWARE_ACCELERATORS, HARDWARE_VENDORS, matchesMemoryBucket,
  parseHardwareSpec, type HardwareMemoryBucket,
} from "@/modules/community/benchmark-hardware-taxonomy";
import {
  COMMON_MEMORY_TIERS_GB, computeLaunchHardwareHint, recommendMemoryTierGb, type LaunchMemoryKind,
} from "@/modules/community/benchmark-memory-hint";
import { MIN_FRONTIER_PASS_RATE } from "@/modules/community/benchmark-quality-floor";
import { buildUnifiedDataset } from "@/modules/community/benchmark-unified";
import type { PublicBenchmarkSubmission, PublicCommunityAggregate } from "@/modules/community/contracts";
import { parseLaunchConfig, parseStrictLaunchConfig } from "@/modules/community/launch-config-parse";
import {
  formatOrgMonogram, resolveModelPublishingIdentity, resolveOrgLogo,
} from "@/modules/community/model-org-logos";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";
import orgAvatarsManifest from "@/modules/community/org-avatars-manifest.json";
import { parseLaunchConfig as parseEdgeLaunchConfig } from "../../supabase/functions/inferyard-submit/launch-config";

const GIB = 1024 ** 3;
const EMPTY_HW = buildHardwareIndex([], [], []);

const makeOfficial = (o: Partial<OfficialBenchmarkEntry>): OfficialBenchmarkEntry => ({
  id: "o1", artifact_id: "model-a", model_title: "Model A", quantization: "Q4_K_M",
  model_publisher: "acme", artifact_publisher: "", sources: [],
  hardware_label: "Apple M5 Pro 64GB", engine: "llama-cpp", backend: "metal",
  suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3",
  reasoning_mode: "off", speed_metric: "decode_tps", speed_tps: 50,
  passed: 90, total: 100, pass_rate: 0.9, peak_mem_bytes: null, peak_gpu_mem_bytes: null,
  decode_tps: 50, output_tps: null, latency_p50_ms: null, latency_p95_ms: null,
  context_size: 8192, measured_at: "2026-11-01T00:00:00Z", ...o,
});

const makeAggregate = (o: Partial<PublicCommunityAggregate>): PublicCommunityAggregate => ({
  artifact_id: "model-a", hardware_class: "apple-m5-pro-64gb", engine: "mlx-lm",
  backend: "metal", suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3",
  reasoning_mode: "off", speed_metric: "decode_tps", median_tps: 40, p25_tps: 35, p75_tps: 45,
  median_pass_rate: 0.9, sample_count: 3, contributor_count: 2,
  updated_at: "2026-11-06T00:00:00Z", median_peak_mem_bytes: null,
  median_peak_gpu_mem_bytes: null, median_latency_p50_ms: null, ...o,
});

const makeSubmission = (o: Partial<PublicBenchmarkSubmission>): PublicBenchmarkSubmission => ({
  id: 1, artifact_id: "model-a", engine: "mlx-lm", backend: "metal", suite: "zh-core",
  bundle_version: "3.1.0", scorer_version: "phase2.v3", reasoning_mode: "off",
  speed_metric: "decode_tps", speed_tps: 40, passed: 80, total: 100, pass_rate: 0.8,
  peak_mem_bytes: null, peak_gpu_mem_bytes: null, decode_tps: null, output_tps: null,
  latency_p50_ms: null, latency_p95_ms: null, context_size: 8192,
  hardware_label: "Apple M5 Pro 64GB", hardware_class: "apple-m5-pro-64gb",
  visibility: "public", submitter_login: "alice", submitter_avatar_url: null,
  verified_at: "2026-11-05T00:00:00Z", created_at: "2026-11-04T00:00:00Z", ...o,
});

const makeAgentMetrics = (agentId: string, contextTier: number) => ({
  agent_id: agentId, agent_version: "0.4.0", protocol_mode: "native_chat" as const,
  scenario_id: "repo-fix", context_tier: contextTier, actual_context_min_tokens: 4096,
  actual_context_median_tokens: 8192, actual_context_max_tokens: 16384,
  sweet_spot_reached: true, cold_prefill_tps: 500, cold_ttft_s: 1.5,
  prefill_source: "engine" as const, warm_ttft_p50_ms: 120, warm_ttft_p95_ms: 250,
  incremental_prefill_tps: 400, cache_hit_rate: 0.8, agent_prefix_stability: 0.9,
  decode_tps_median: 55, decode_curve: [], primary_turns: 4, total_tool_calls: 6,
  valid_tool_call_rate: 0.95, protocol_errors: 0, compaction_count: 0,
  completion_status: "completed" as const, wall_time_s: 20, model_time_s: 15, agent_overhead_s: 5,
});

describe("WEB-110-02: buildHardwareProfiles engineShowdown comparability and invariants", () => {
  const arbEntry = fc.record({
    provenance: fc.constantFrom("official" as const, "community" as const),
    artifact_id: fc.constantFrom("alpha-7b", "beta-32b", "gamma-70b"),
    engine: fc.constantFrom("splash", "strata", "llama-cpp", "mlx-lm"),
    suite: fc.constantFrom("zh-core", "zh-os-ops", "zh-vision", "agent-interaction"),
    context_size: fc.constantFrom(null, 8192, 32768, 131072),
    reasoning_mode: fc.constantFrom("off" as const, "on" as const),
    speed_metric: fc.constantFrom("decode_tps" as const, "output_tps" as const),
    agent_id: fc.constantFrom("dima", "codex"),
    pass_rate: fc.oneof(
      fc.constant(null),
      fc.integer({ min: 0, max: 69 }).map((n) => n / 100),
      fc.integer({ min: 70, max: 100 }).map((n) => n / 100),
    ),
    speed_tps: fc.integer({ min: 1, max: 5000 }).map((n) => n / 10),
  });

  it("enforces exact cohort comparability, quality floor, community context requirement, and speed order", async () => {
    await fc.assert(
      fc.property(
        fc.array(arbEntry, { minLength: 2, maxLength: 18 }),
        fc.constantFrom("unified" as const, "official" as const, "community" as const),
        (entries, scope) => {
          const officialRows: OfficialBenchmarkEntry[] = [];
          const aggregateRows: PublicCommunityAggregate[] = [];
          entries.forEach((e, idx) => {
            const isAgent = e.suite === "agent-interaction";
            const ctx = e.context_size;
            const am = isAgent && ctx !== null ? makeAgentMetrics(e.agent_id, ctx) : null;
            if (e.provenance === "official") {
              officialRows.push(makeOfficial({
                id: `o-${idx}`, artifact_id: e.artifact_id, model_title: e.artifact_id,
                engine: e.engine, suite: e.suite, context_size: ctx,
                reasoning_mode: e.reasoning_mode, speed_metric: e.speed_metric, speed_tps: e.speed_tps,
                decode_tps: e.speed_metric === "decode_tps" ? e.speed_tps : null,
                output_tps: e.speed_metric === "output_tps" ? e.speed_tps : null,
                pass_rate: e.pass_rate,
                passed: e.pass_rate === null ? null : Math.round(e.pass_rate * 100),
                total: e.pass_rate === null ? null : 100,
                agent_id: isAgent ? e.agent_id : null, agent_metrics: am,
              }));
            } else {
              aggregateRows.push(makeAggregate({
                artifact_id: e.artifact_id, engine: e.engine, suite: e.suite,
                reasoning_mode: e.reasoning_mode, speed_metric: e.speed_metric,
                median_tps: e.speed_tps, median_pass_rate: e.pass_rate,
                recommended_launch_config: ctx !== null ? { context_size: ctx } : null,
                agent_id: isAgent ? e.agent_id : undefined, median_agent_metrics: am,
              }));
            }
          });
          const dataset = buildUnifiedDataset({ official: officialRows, aggregates: aggregateRows, submissions: [], artifactMeta: {} });
          for (const profile of buildHardwareProfiles(dataset, scope)) {
            const showdown = profile.engineShowdown;
            expect(showdown.length === 0 || showdown.length >= 2).toBe(true);
            expect(profile.engineShowdownModel === null).toBe(showdown.length < 2);
            if (showdown.length === 0) continue;
            const seen = new Set<string>();
            const base = showdown[0]!.row;
            const baseCtx = base.agentMetrics?.context_tier ?? base.contextSize;
            const maxSpeed = showdown[0]!.speed;
            for (let i = 0; i < showdown.length; i++) {
              const item = showdown[i]!;
              const row = item.row;
              const engKey = row.engine.trim().toLowerCase();
              expect(seen.has(engKey)).toBe(false);
              seen.add(engKey);
              expect(row.passRate).not.toBeNull();
              expect(row.passRate!).toBeGreaterThanOrEqual(MIN_FRONTIER_PASS_RATE);
              const effCtx = row.agentMetrics?.context_tier ?? row.contextSize;
              if (row.provenance === "community") expect(effCtx).not.toBeNull();
              expect(row.artifactId).toBe(base.artifactId);
              expect(row.suite.trim().toLowerCase()).toBe(base.suite.trim().toLowerCase());
              expect(effCtx).toBe(baseCtx);
              expect(row.reasoningMode).toBe(base.reasoningMode);
              expect(row.speedMetric.trim().toLowerCase()).toBe(base.speedMetric.trim().toLowerCase());
              expect((row.agentId ?? "").trim().toLowerCase()).toBe((base.agentId ?? "").trim().toLowerCase());
              if (i > 0) expect(showdown[i - 1]!.speed).toBeGreaterThanOrEqual(item.speed);
              expect(item.isFastest).toBe(Math.abs(item.speed - maxSpeed) < 1e-6);
            }
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it("prefers more engines, then core track, then decode_tps, then artifactId, then cohortKey", async () => {
    const mk = (p: string, o: Partial<OfficialBenchmarkEntry>, s1: number, s2: number, third = false) => {
      const isOut = o.speed_metric === "output_tps";
      const list = [
        makeOfficial({ id: `${p}-1`, engine: "splash", speed_tps: s1, decode_tps: isOut ? null : s1, output_tps: isOut ? s1 : null, ...o }),
        makeOfficial({ id: `${p}-2`, engine: "strata", speed_tps: s2, decode_tps: isOut ? null : s2, output_tps: isOut ? s2 : null, ...o }),
      ];
      if (third) list.push(makeOfficial({ id: `${p}-3`, engine: "mlx-lm", speed_tps: s1 + 1, decode_tps: isOut ? null : s1 + 1, output_tps: isOut ? s1 + 1 : null, ...o }));
      return list;
    };
    await fc.assert(
      fc.property(fc.integer({ min: 10, max: 300 }), fc.integer({ min: 10, max: 300 }), (s1, s2) => {
        const run = (official: OfficialBenchmarkEntry[]) =>
          buildHardwareProfiles(buildUnifiedDataset({ official, aggregates: [], submissions: [], artifactMeta: {} }))[0];
        expect(run([
          ...mk("c", { artifact_id: "z-core", model_title: "z-core", suite: "zh-core", speed_metric: "output_tps" }, s1, s2),
          ...mk("o", { artifact_id: "a-os", model_title: "a-os", suite: "zh-os-ops", speed_metric: "decode_tps" }, s1 + 50, s2 + 50),
        ])?.engineShowdownModel).toBe("z-core");
        expect(run([
          ...mk("d", { artifact_id: "z-dec", model_title: "z-dec", suite: "zh-core", speed_metric: "decode_tps" }, s1, s2),
          ...mk("u", { artifact_id: "a-out", model_title: "a-out", suite: "zh-core", speed_metric: "output_tps" }, s1 + 50, s2 + 50),
        ])?.engineShowdownModel).toBe("z-dec");
        expect(run([
          ...mk("t", { artifact_id: "z-three", model_title: "z-three", suite: "zh-vision", speed_metric: "output_tps" }, s1, s2, true),
          ...mk("k", { artifact_id: "a-two", model_title: "a-two", suite: "zh-core", speed_metric: "decode_tps" }, s1 + 100, s2 + 100),
        ])?.engineShowdownModel).toBe("z-three");
        expect(run([
          ...mk("on", { artifact_id: "same-m", model_title: "same-m", suite: "zh-core", reasoning_mode: "on" }, s1 + 50, s2 + 50),
          ...mk("off", { artifact_id: "same-m", model_title: "same-m", suite: "zh-core", reasoning_mode: "off" }, s1, s2),
        ])?.engineShowdown[0]?.row.reasoningMode).toBe("off");
      }),
      { numRuns: 50 },
    );
  });
});

describe("WEB-103-02: classifyHardware taxonomy and matchesMemoryBucket monotonicity", () => {
  it("classifies Ryzen AI Max and Strix Halo as unified AMD even with Radeon iGPU tokens", async () => {
    const arbAmdUnified = fc
      .record({
        prefix: fc.constantFrom("", "AMD ", "amd ", "Framework Desktop "),
        core: fc.constantFrom("Ryzen AI Max", "Ryzen AI Max+ 395", "RYZEN AI MAX 390", "ryzen   ai   max", "Strix Halo", "STRIX HALO", "strix halo"),
        igpu: fc.constantFrom("", " Radeon 8060S", " Radeon 8050S"),
        memGb: fc.constantFrom(32, 64, 96, 128, 256),
        unit: fc.constantFrom("GB", "GiB", "GB RAM", "GB Unified"),
      })
      .map((r) => ({ label: `${r.prefix}${r.core}${r.igpu} ${r.memGb}${r.unit}`, memGb: r.memGb }));

    await fc.assert(
      fc.property(arbAmdUnified, ({ label, memGb }) => {
        expect(classifyHardware("amd-apu-key", label)).toMatchObject({
          unknown: false, vendor: "amd", accelerator: "unified", ramGb: memGb, vramGb: null, budgetGb: memGb,
        });
      }),
      { numRuns: 100 },
    );
  });

  it("classifies Apple M-series as unified, unknown tokens as unknown-hardware, and enforces bucket monotonicity", async () => {
    const arbApple = fc.record({
      prefix: fc.constantFrom("", "Apple ", "APPLE "),
      gen: fc.integer({ min: 1, max: 9 }),
      tier: fc.constantFrom("", " Pro", " Max", " Ultra", "-Max"),
      mem: fc.constantFrom("16GB", "32GB", "64GB", "128GB", "512GB"),
    }).map((r) => `${r.prefix}M${r.gen}${r.tier} ${r.mem}`);

    await fc.assert(fc.property(arbApple, (label) => {
      expect(classifyHardware("apple-hw", label)).toMatchObject({ unknown: false, vendor: "apple", accelerator: "unified" });
    }), { numRuns: 80 });

    await fc.assert(fc.property(fc.constantFrom("", "unknown", "UNKNOWN", "unknown-hardware", "  Unknown Hardware  ", "---"), (tok) => {
      expect(classifyHardware(tok, tok)).toMatchObject({ unknown: true, key: "unknown-hardware", vendor: "other", accelerator: "cpu", budgetGb: null });
    }), { numRuns: 40 });

    const ceilings: readonly HardwareMemoryBucket[] = ["le8", "le16", "le24", "le48", "le64"];
    const arbOptBytes = fc.option(fc.oneof(fc.integer({ min: -1024, max: 0 }), fc.integer({ min: 1, max: 160 }).map((g) => g * GIB)), { nil: null });
    await fc.assert(
      fc.property(
        fc.constantFrom(...HARDWARE_VENDORS), fc.constantFrom(...HARDWARE_ACCELERATORS),
        fc.option(fc.integer({ min: 4, max: 256 }), { nil: null }), arbOptBytes, arbOptBytes,
        (vendor, accelerator, budgetGb, ramBytes, vramBytes) => {
          const spec = parseHardwareSpec({
            vendor, accelerator,
            ...(budgetGb !== null ? (accelerator === "gpu" ? { vram_gb: budgetGb } : { ram_gb: budgetGb }) : {}),
          });
          expect(spec).not.toBeNull();
          const hw = classifyHardware("hw-key", "Custom Box", spec);
          expect(matchesMemoryBucket(hw, ramBytes, vramBytes, "all")).toBe(true);
          const flags = ceilings.map((b) => matchesMemoryBucket(hw, ramBytes, vramBytes, b));
          for (let i = 1; i < flags.length; i++) if (flags[i - 1]) expect(flags[i]).toBe(true);
          if (hw.budgetGb === null && ((ramBytes ?? 0) > 0 || (vramBytes ?? 0) > 0)) {
            expect(flags[flags.length - 1]).not.toBe(matchesMemoryBucket(hw, ramBytes, vramBytes, "gt64"));
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("WEB-108-01a: recommendMemoryTierGb, computeLaunchHardwareHint, and memory_override omission parity", () => {
  it("recommends monotonic 75%-host / 90%-VRAM headroom tiers and returns null for invalid byte counts", async () => {
    const arbKind = fc.constantFrom<LaunchMemoryKind>("unified", "ram", "vram");
    await fc.assert(
      fc.property(
        fc.oneof(fc.constant(0), fc.double({ min: -1e15, max: 0, noNaN: true }), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY), fc.constant(Number.NEGATIVE_INFINITY)),
        arbKind,
        (bad, kind) => { expect(recommendMemoryTierGb(bad, kind)).toBeNull(); },
      ),
      { numRuns: 80 },
    );
    await fc.assert(
      fc.property(
        fc.double({ min: 1, max: 1500 * GIB, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 1, max: 1500 * GIB, noNaN: true, noDefaultInfinity: true }),
        arbKind,
        (rawA, rawB, kind) => {
          const [a, b] = rawA <= rawB ? [rawA, rawB] : [rawB, rawA];
          const ratio = kind === "vram" ? 0.9 : 0.75;
          const tierA = recommendMemoryTierGb(a, kind)!;
          const tierB = recommendMemoryTierGb(b, kind)!;
          expect(tierA).toBeLessThanOrEqual(tierB);
          for (const [bytes, tier] of [[a, tierA], [b, tierB]] as const) {
            const targetGb = bytes / GIB / ratio;
            expect(tier).toBeGreaterThanOrEqual(targetGb - 1e-9);
            if (targetGb - 1e-9 <= 512) expect(COMMON_MEMORY_TIERS_GB.includes(tier as (typeof COMMON_MEMORY_TIERS_GB)[number])).toBe(true);
            else { expect(tier % 64).toBe(0); expect(tier - 64).toBeLessThan(targetGb); }
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("selects accelerator-appropriate memory kind, hides unknown hardware labels, and omits memory_override false in Web and Edge", async () => {
    const arbBytes = fc.integer({ min: 1, max: 400 }).map((gb) => gb * GIB);
    await fc.assert(
      fc.property(
        fc.constantFrom(
          { key: "nvidia-rtx-4090-24gb", label: "NVIDIA RTX 4090 24GB", kind: "gpu" as const },
          { key: "apple-m4-max-64gb", label: "Apple M4 Max 64GB", kind: "unified" as const },
          { key: "amd-epyc-9654", label: "AMD EPYC 9654 128GB", kind: "cpu" as const },
          { key: "unknown-hardware", label: "Unknown Hardware", kind: "unknown" as const },
        ),
        fc.option(arbBytes, { nil: null }), fc.option(arbBytes, { nil: null }), fc.option(fc.boolean(), { nil: undefined }),
        (hw, ram, vram, memOverride) => {
          const hint = computeLaunchHardwareHint({
            hardwareKey: hw.key, hardwareLabel: hw.label, peakMemBytes: ram, peakGpuMemBytes: vram,
            launchConfig: memOverride !== undefined ? { memory_override: memOverride } : null,
          });
          expect(hint.memoryOverride).toBe(memOverride === true);
          expect(hint.unknownHardware).toBe(hw.kind === "unknown");
          expect(hint.hardwareLabel).toBe(hw.kind === "unknown" ? null : hw.label);
          expect(hint.recommendedGb).toBe(hint.peakBytes !== null ? recommendMemoryTierGb(hint.peakBytes, hint.memoryKind) : null);
          if (hw.kind === "gpu") {
            if (vram !== null) expect(hint).toMatchObject({ peakBytes: vram, memoryKind: "vram" });
            else if (ram !== null) expect(hint).toMatchObject({ peakBytes: ram, memoryKind: "ram" });
          } else if (hw.kind === "unified") {
            expect(hint).toMatchObject({ peakBytes: ram ?? vram, memoryKind: "unified" });
          } else if (hw.kind === "cpu") {
            if (ram !== null) expect(hint).toMatchObject({ peakBytes: ram, memoryKind: "ram" });
            else if (vram !== null) expect(hint).toMatchObject({ peakBytes: vram, memoryKind: "vram" });
          }
        },
      ),
      { numRuns: 120 },
    );

    await fc.assert(
      fc.property(fc.option(fc.integer({ min: 1, max: 262_144 }), { nil: undefined }), fc.option(fc.boolean(), { nil: undefined }), fc.boolean(), (contextSize, formal, memoryOverride) => {
        const raw: Record<string, unknown> = { memory_override: memoryOverride };
        if (contextSize !== undefined) raw.context_size = contextSize;
        if (formal !== undefined) raw.formal = formal;
        const strict = parseStrictLaunchConfig(raw);
        expect(parseLaunchConfig(raw)).toEqual(strict);
        expect(parseEdgeLaunchConfig({ launch_config: raw })).toEqual(strict);
        if (!memoryOverride) {
          expect(strict?.memory_override).toBeUndefined();
          if (strict !== null) expect(Object.hasOwn(strict, "memory_override")).toBe(false);
        } else expect(strict?.memory_override).toBe(true);
      }),
      { numRuns: 100 },
    );

    await fc.assert(fc.property(fc.constantFrom("true", "false", 1, 0, {}, []), (bad) => {
      expect(() => parseStrictLaunchConfig({ memory_override: bad })).toThrow("invalid_launch_config");
      expect(() => parseEdgeLaunchConfig({ launch_config: { memory_override: bad } })).toThrow("invalid_launch_config");
    }), { numRuns: 30 });
  });
});

describe("WEB-81-01: resolveOrgLogo exact-alias safety and formatOrgMonogram invariants", () => {
  const OFFICIAL_ALIASES = [
    "unsloth", "unsloth ai", "unslothai", "google", "google deepmind", "deepmind",
    "qwen", "alibaba", "alibaba cloud", "alibaba-nlp", "tongyi", "tongyi lab",
    "meta", "meta ai", "meta-models", "meta-llama", "facebook", "facebookresearch",
    "openai", "zhipu", "zhipu ai", "zhipuai", "zai", "zai-org", "z.ai", "thudm",
    "liquidai", "liquid-ai", "liquid ai", "huggingface", "hugging face",
    "huggingfacetb", "huggingfaceh4", "hf", "polystrata", "simplexai",
    "mlx", "mlx-community", "ml-explore", "ggml", "ggml-org", "ggerganov",
    "llama.cpp", "llama-cpp", "lmstudio", "lmstudio-community", "lm studio",
    "deepseek", "deepseek-ai", "nvidia", "microsoft", "mistral", "mistralai",
    "mistral ai", "openbmb", "modelbest", "moonshot", "moonshotai", "moonshot ai",
    "kimi", "minimax", "minimaxai", "tencent", "hunyuan", "tencent-hunyuan",
    "bytedance", "bytedance-seed", "doubao", "baidu", "stepfun", "stepfun-ai",
    "baichuan", "baichuan-inc", "internlm", "opencompass", "shanghai ai laboratory",
    "shanghai ai lab", "cohere", "cohereforai", "coherelabs", "cohere labs", "c4ai",
    "ibm", "ibm-granite", "tii", "tiiuae", "xiaomi", "xiaomimimo", "meituan",
    "meituan-longcat", "inclusionai", "01-ai", "01ai", "anthropic", "xai",
    "xai-org", "x.ai", "ollama",
  ] as const;

  const ALL_KNOWN_ALIASES = new Set<string>([
    ...OFFICIAL_ALIASES,
    ...Object.keys(orgAvatarsManifest.aliases).map((k) => k.trim().toLowerCase()),
  ]);

  it("matches exact aliases case/trim-insensitively and rejects substring-wrapped handles", async () => {
    const arbAlias = fc.constantFrom(...OFFICIAL_ALIASES);
    const arbWrap = fc
      .tuple(arbAlias, fc.stringMatching(/^[a-z0-9]{2,8}$/), fc.constantFrom("pre", "suf", "dash", "under", "space"))
      .map(([alias, affix, mode]) =>
        mode === "pre" ? `${affix}${alias}` : mode === "suf" ? `${alias}${affix}` : mode === "dash" ? `${affix}-${alias}` : mode === "under" ? `${alias}_${affix}` : `${affix} ${alias}`,
      )
      .filter((cand) => !ALL_KNOWN_ALIASES.has(cand.trim().toLowerCase()));

    await fc.assert(fc.property(arbAlias, fc.constantFrom("lower", "upper", "mixed"), fc.stringMatching(/^ {0,3}$/), (alias, casing, pad) => {
      const styled = casing === "upper" ? alias.toUpperCase() : casing === "mixed" ? alias.charAt(0).toUpperCase() + alias.slice(1) : alias;
      const logo = resolveOrgLogo(`${pad}${styled}${pad}`);
      expect(logo).not.toBeNull();
      expect(logo?.src.startsWith("/images/orgs/")).toBe(true);
    }), { numRuns: 100 });

    await fc.assert(fc.property(arbWrap, (wrapped) => { expect(resolveOrgLogo(wrapped)).toBeNull(); }), { numRuns: 200 });
  });

  it("formats monograms cleanly without throwing and resolves org priority", async () => {
    await fc.assert(fc.property(fc.string({ maxLength: 48 }), (input) => {
      const monogram = formatOrgMonogram(input);
      expect(monogram).toBe(monogram.toUpperCase());
      expect(Array.from(monogram).length).toBeLessThanOrEqual(2);
      if (!/[A-Za-z0-9]/.test(input)) expect(monogram).toBe("");
    }), { numRuns: 150 });

    await fc.assert(fc.property(
      fc.stringMatching(/^[A-Za-z][A-Za-z0-9-]{1,12}$/).filter((s) => s.toLowerCase() !== "community"),
      fc.stringMatching(/^[A-Za-z][A-Za-z0-9-]{1,12}$/).filter((s) => s.toLowerCase() !== "community"),
      (owner, mp) => {
        const id = resolveModelPublishingIdentity({
          artifactPublisher: "community", modelPublisher: mp,
          sources: [{ platform: "huggingface", repo: `${owner}/model`, url: "https://example.com" }],
        });
        expect(id.org.toLowerCase()).toBe(owner.toLowerCase());
      },
    ), { numRuns: 80 });
  });
});

describe("WEB-97-01: aggregateToRow and submissionToRow normalize omitted optional fields to strict null", () => {
  type OptSpec = { kind: "omit" | "undef" | "null" } | { kind: "val"; val: number };
  const arbOpt: fc.Arbitrary<OptSpec> = fc.oneof(
    fc.constant({ kind: "omit" as const }), fc.constant({ kind: "undef" as const }),
    fc.constant({ kind: "null" as const }),
    fc.integer({ min: 1, max: 100_000_000 }).map((val) => ({ kind: "val" as const, val })),
  );
  const applyOpt = (target: Record<string, unknown>, key: string, spec: OptSpec) => {
    if (spec.kind === "val") target[key] = spec.val;
    else if (spec.kind === "omit") delete target[key];
    else if (spec.kind === "undef") target[key] = undefined;
    else target[key] = null;
  };

  it("never leaves metric properties undefined when PostgREST omits legacy columns", async () => {
    await fc.assert(fc.property(arbOpt, arbOpt, arbOpt, (mem, gpu, lat) => {
      const raw = { ...makeAggregate({}) } as Record<string, unknown>;
      applyOpt(raw, "median_peak_mem_bytes", mem);
      applyOpt(raw, "median_peak_gpu_mem_bytes", gpu);
      applyOpt(raw, "median_latency_p50_ms", lat);
      const row = aggregateToRow(raw as unknown as PublicCommunityAggregate, undefined, EMPTY_HW);
      expect(row.peakMemBytes).toBe(mem.kind === "val" ? mem.val : null);
      expect(row.peakGpuMemBytes).toBe(gpu.kind === "val" ? gpu.val : null);
      expect(row.latencyP50Ms).toBe(lat.kind === "val" ? lat.val : null);
      expect(row.latencyP95Ms).toBeNull();
      expect(row.contextSize).toBeNull();
    }), { numRuns: 100 });

    await fc.assert(fc.property(arbOpt, arbOpt, arbOpt, arbOpt, arbOpt, (mem, gpu, lat50, lat95, ctx) => {
      const raw = { ...makeSubmission({}) } as Record<string, unknown>;
      applyOpt(raw, "peak_mem_bytes", mem);
      applyOpt(raw, "peak_gpu_mem_bytes", gpu);
      applyOpt(raw, "latency_p50_ms", lat50);
      applyOpt(raw, "latency_p95_ms", lat95);
      applyOpt(raw, "context_size", ctx);
      const row = submissionToRow(raw as unknown as PublicBenchmarkSubmission, undefined, EMPTY_HW);
      expect(row.peakMemBytes).toBe(mem.kind === "val" ? mem.val : null);
      expect(row.peakGpuMemBytes).toBe(gpu.kind === "val" ? gpu.val : null);
      expect(row.latencyP50Ms).toBe(lat50.kind === "val" ? lat50.val : null);
      expect(row.latencyP95Ms).toBe(lat95.kind === "val" ? lat95.val : null);
      expect(row.contextSize).toBe(ctx.kind === "val" ? ctx.val : null);
    }), { numRuns: 100 });
  });
});
