import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { isCredentialToken, isSecretLaunchKey, parseLaunchConfig } from "@/modules/community/launch-config";
import { parseCommunitySubmission } from "../../supabase/functions/inferyard-submit/validate";

const BASE_PAYLOAD = {
  schema_version: "community-submission.v1" as const,
  source_manifest_sha256: "a".repeat(64),
  artifact_id: "qwen3-32b-strata",
  engine: "strata",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off" as const,
  speed_metric: "decode_tps" as const,
  speed_tps: 48.2,
  passed: 54,
  total: 60,
  pass_rate: 0.9,
  peak_mem_bytes: 20_000_000_000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "apple-m4-max-64gb",
};

const BLOCKED_LOADER_KEYS = new Set([
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "DYLD_FRAMEWORK_PATH",
  "LD_PRELOAD",
  "PYTHONINSPECT",
  "PYTHONSTARTUP",
]);

const MODEL_EXT_RE = /\.(gguf|strata|safetensors|bin|mlx)$/i;

const arbSafeEnvKey = fc
  .stringMatching(/^[A-Z][A-Z0-9_]{1,18}$/)
  .filter((k) => !isSecretLaunchKey(k) && !BLOCKED_LOADER_KEYS.has(k) && !k.startsWith("DYLD_"));

const arbSafeReqKey = fc
  .stringMatching(/^[a-z][a-z0-9_]{0,16}$/)
  .filter(
    (k) =>
      !isSecretLaunchKey(k) &&
      !BLOCKED_LOADER_KEYS.has(k.toUpperCase()) &&
      !k.toUpperCase().startsWith("DYLD_"),
  );

const arbSafeVal = fc
  .stringMatching(/^[A-Za-z0-9._+-]{1,24}$/)
  .filter((v) => !isCredentialToken(v) && !MODEL_EXT_RE.test(v));

const arbValidEnv = fc
  .array(fc.tuple(arbSafeEnvKey, arbSafeVal), { minLength: 1, maxLength: 8 })
  .map((entries) => Object.fromEntries(entries));

const arbValidReqParams = fc
  .array(
    fc.tuple(
      arbSafeReqKey,
      fc.oneof(
        arbSafeVal,
        fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
        fc.boolean(),
      ),
    ),
    { minLength: 1, maxLength: 8 },
  )
  .map((entries) => Object.fromEntries(entries));

const arbSafeChangedArg = fc.constantFrom(
  "--kv-grow",
  "--kv-resident",
  "--batch-mtp",
  "--flash-attn",
  "-fa",
  "--cache-type-k",
  "--cache-type-v",
  "--ubatch-size",
  "--batch-size",
  "--n-gpu-layers",
  "-ngl",
  "--threads",
  "-t",
  "--kv-format",
  "--kv-bits",
  "--gpu-memory-utilization",
);

const arbValidTuning = fc
  .record({
    source: fc.constantFrom(
      "strata_auto" as const,
      "splash_auto" as const,
      "llama_cpp_auto" as const,
      "mlx_lm_auto" as const,
      "vllm_auto" as const,
      "inferyard_sweep" as const,
      "manual" as const,
    ),
    answer_class: fc.option(
      fc.constantFrom(
        "exact" as const,
        "placement" as const,
        "nonrepeatable" as const,
        "quality" as const,
      ),
      { nil: undefined },
    ),
    mode: fc.option(fc.constantFrom("quick" as const, "thorough" as const), { nil: undefined }),
    gain_pct: fc.option(
      fc.double({ min: -100, max: 10000, noNaN: true, noDefaultInfinity: true }),
      { nil: undefined },
    ),
    base_tps: fc.option(
      fc.double({ min: 0.01, max: 100000, noNaN: true, noDefaultInfinity: true }),
      { nil: undefined },
    ),
    tuned_tps: fc.option(
      fc.double({ min: 0.01, max: 100000, noNaN: true, noDefaultInfinity: true }),
      { nil: undefined },
    ),
    changed_args: fc.option(
      fc.uniqueArray(arbSafeChangedArg, { minLength: 1, maxLength: 6 }),
      { nil: undefined },
    ),
    changed_env: fc.option(
      fc.uniqueArray(arbSafeEnvKey, { minLength: 1, maxLength: 4 }),
      { nil: undefined },
    ),
    changed_request_params: fc.option(
      fc.uniqueArray(arbSafeReqKey, { minLength: 1, maxLength: 4 }),
      { nil: undefined },
    ),
  })
  .map((t) => {
    const out: Record<string, unknown> = { source: t.source };
    if (t.answer_class !== undefined) out.answer_class = t.answer_class;
    if (t.mode !== undefined) out.mode = t.mode;
    if (t.gain_pct !== undefined) out.gain_pct = t.gain_pct;
    if (t.base_tps !== undefined) out.base_tps = t.base_tps;
    if (t.tuned_tps !== undefined) out.tuned_tps = t.tuned_tps;
    if (t.changed_args !== undefined) out.changed_args = t.changed_args;
    if (t.changed_env !== undefined) out.changed_env = t.changed_env;
    if (t.changed_request_params !== undefined) out.changed_request_params = t.changed_request_params;
    return out;
  });

const arbValidLaunchConfig = fc
  .record({
    startup_args: fc.option(
      fc.array(
        fc.constantFrom(
          "--kv-grow",
          "--kv-resident",
          "65536",
          "32768",
          "--kv-format",
          "nvfp4",
          "bf16",
          "--activations",
          "auto",
          "--ple-memory",
          "off",
          "--disable-ane",
          "-fa",
          "on",
          "--batch-size",
          "2048",
          "--kv-bits",
          "8",
          "--gpu-memory-utilization",
          "0.92",
          "--kv-cache-dtype",
          "fp8",
        ),
        {
          minLength: 1,
          maxLength: 8,
        },
      ),
      { nil: undefined },
    ),
    context_size: fc.option(fc.integer({ min: 1, max: 262_144 }), { nil: undefined }),
    gpu_layers: fc.option(fc.integer({ min: -1, max: 9999 }), { nil: undefined }),
    threads: fc.option(fc.integer({ min: 1, max: 4096 }), { nil: undefined }),
    formal: fc.option(fc.boolean(), { nil: undefined }),
    env: fc.option(arbValidEnv, { nil: undefined }),
    request_params: fc.option(arbValidReqParams, { nil: undefined }),
    tuning: fc.option(arbValidTuning, { nil: undefined }),
  })
  .map((cfg) => {
    const out: Record<string, unknown> = {};
    if (cfg.startup_args !== undefined) out.startup_args = cfg.startup_args;
    if (cfg.context_size !== undefined) out.context_size = cfg.context_size;
    if (cfg.gpu_layers !== undefined) out.gpu_layers = cfg.gpu_layers;
    if (cfg.threads !== undefined) out.threads = cfg.threads;
    if (cfg.formal !== undefined) out.formal = cfg.formal;
    if (cfg.env !== undefined) out.env = cfg.env;
    if (cfg.request_params !== undefined) out.request_params = cfg.request_params;
    if (cfg.tuning !== undefined) out.tuning = cfg.tuning;
    return out;
  });

function runBoth(launchConfig: unknown) {
  const payload = { ...BASE_PAYLOAD, launch_config: launchConfig };
  const zodRes = communitySubmissionInputSchema.safeParse(payload);
  let edgeOk = false;
  let edgeData: unknown;
  let edgeError = "";
  try {
    edgeData = parseCommunitySubmission(payload);
    edgeOk = true;
  } catch (err) {
    edgeOk = false;
    edgeError = err instanceof Error ? err.message : String(err);
  }
  return { zodRes, edgeOk, edgeData, edgeError };
}

describe("launch_config Web/Edge validation parity properties", () => {
  it("accepts valid launch_config with env, request_params, and tuning identically across Edge, Zod, and lenient sanitizer", async () => {
    await fc.assert(
      fc.property(arbValidLaunchConfig, (cfg) => {
        const { zodRes, edgeOk, edgeData } = runBoth(cfg);
        expect(zodRes.success).toBe(true);
        expect(edgeOk).toBe(true);
        if (zodRes.success) {
          expect(edgeData).toEqual(zodRes.data);
          expect(parseLaunchConfig(cfg)).toEqual(zodRes.data.launch_config);
        }
      }),
      { numRuns: 150 },
    );
  });

  it("maintains exact reject parity under secret keys, credential values, and out-of-bounds mutations", async () => {
    const arbSecretWord = fc.constantFrom(
      "KEY",
      "TOKEN",
      "SECRET",
      "PASSWORD",
      "PASSWD",
      "AUTH",
      "CREDENTIAL",
      "COOKIE",
      "PRIVATE",
      "BEARER",
    );

    const arbBadMutation = fc.oneof(
      arbSecretWord.map((w) => ({
        kind: "cred" as const,
        patch: { env: { [`MY_${w}_VAL`]: "1" } },
      })),
      arbSecretWord.map((w) => ({
        kind: "cred" as const,
        patch: { request_params: { [`my_${w.toLowerCase()}`]: "1" } },
      })),
      fc.constant({ kind: "cred" as const, patch: { env: { STRATA_OPT: "sk-live-123" } } }),
      fc.constant({ kind: "cred" as const, patch: { env: { STRATA_OPT: "ghp_1234567890abcdefghij" } } }),
      fc.constant({ kind: "cred" as const, patch: { env: { STRATA_OPT: "github_pat_11ABCDEF012345" } } }),
      fc.constant({ kind: "cred" as const, patch: { env: { STRATA_OPT: "hf_liveSecretToken123456" } } }),
      fc.constant({ kind: "cred" as const, patch: { env: { STRATA_OPT: "Bearer secret-tok-123" } } }),
      fc.constant({
        kind: "cred" as const,
        patch: { env: { STRATA_OPT: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig999" } },
      }),
      fc.constant({ kind: "cred" as const, patch: { startup_args: ["--hf_token=abc"] } }),
      fc.constant({ kind: "cred" as const, patch: { command: ["llama-server", "--openai-api-key=abc"] } }),
      fc.constant({ kind: "invalid" as const, patch: { command: ["llama-server", "-m", "/Users/alice/m.gguf"] } }),
      fc.constant({ kind: "invalid" as const, patch: { startup_args: ["--host", "0.0.0.0"] } }),
      fc.constant({ kind: "invalid" as const, patch: { startup_args: ["-H", "0.0.0.0"] } }),
      fc
        .tuple(
          fc.constantFrom(
            "strata_auto" as const,
            "splash_auto" as const,
            "llama_cpp_auto" as const,
            "mlx_lm_auto" as const,
            "vllm_auto" as const,
          ),
          fc.oneof(
            fc.double({ min: -10000, max: -100.01, noNaN: true, noDefaultInfinity: true }),
            fc.double({ min: 10000.01, max: 50000, noNaN: true, noDefaultInfinity: true }),
          ),
        )
        .map(([source, gain]) => ({
          kind: "invalid" as const,
          patch: { tuning: { source, gain_pct: gain } },
        })),
      fc
        .tuple(
          fc.constantFrom(
            "strata_auto" as const,
            "splash_auto" as const,
            "llama_cpp_auto" as const,
            "mlx_lm_auto" as const,
            "vllm_auto" as const,
          ),
          fc.constantFrom("bad", "", "approx"),
        )
        .map(([source, cls]) => ({
          kind: "invalid" as const,
          patch: { tuning: { source, answer_class: cls } },
        })),
      fc
        .constantFrom(
          "unknown_auto",
          "splash_manual",
          "llama_cpp_manual",
          "mlx_lm_manual",
          "vllm_manual",
          "",
        )
        .map((badSource) => ({
          kind: "invalid" as const,
          patch: { tuning: { source: badSource } },
        })),
      fc.constant({ kind: "invalid" as const, patch: { env: { bad_lower: "1" } } }),
      fc.constant({ kind: "invalid" as const, patch: { request_params: { BAD_UPPER: 1 } } }),
      fc.constant({ kind: "invalid" as const, patch: { env: { PYTHONINSPECT: "1" } } }),
      fc.constant({ kind: "invalid" as const, patch: { env: { STRATA_DIR: "/opt/strata" } } }),
      fc.constant({
        kind: "invalid" as const,
        patch: { request_params: { profile: "测评".repeat(12) } },
      }),
      fc.constant({
        kind: "invalid" as const,
        patch: { tuning: { source: "strata_auto", base_tps: 0 } },
      }),
      fc.constant({
        kind: "invalid" as const,
        patch: { tuning: { source: "strata_auto", tuned_tps: 100001 } },
      }),
      fc.constant({
        kind: "invalid" as const,
        patch: { tuning: { source: "strata_auto", changed_args: ["--port"] } },
      }),
      fc.constant({
        kind: "cred" as const,
        patch: { tuning: { source: "strata_auto", changed_args: ["--api-key"] } },
      }),
      fc.constant({
        kind: "cred" as const,
        patch: { tuning: { source: "strata_auto", changed_env: ["OPENAI_API_KEY"] } },
      }),
      fc.constant({
        kind: "cred" as const,
        patch: { tuning: { source: "strata_auto", changed_request_params: ["auth_token"] } },
      }),
      fc.constant({
        kind: "invalid" as const,
        patch: { tuning: { source: "strata_auto", changed_env: ["LD_PRELOAD"] } },
      }),
    );

    await fc.assert(
      fc.property(arbValidLaunchConfig, arbBadMutation, (base, mut) => {
        const merged = { ...base, ...mut.patch };
        const { zodRes, edgeOk, edgeError } = runBoth(merged);
        expect(zodRes.success).toBe(false);
        expect(edgeOk).toBe(false);
        expect(edgeError).toBe(
          mut.kind === "cred" ? "launch_config_credentials_forbidden" : "invalid_launch_config",
        );
      }),
      { numRuns: 150 },
    );
  });
});
