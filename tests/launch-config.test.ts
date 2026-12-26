import { describe, expect, it } from "vitest";

import {
  buildInferYardDeepLink,
  countTuningChanges,
  extractStartupArgFlag,
  formatLaunchCommand,
  formatStartupArgChips,
  formatStartupArgChipsWithDiff,
  isCoreParamChanged,
  isStartupArgChipChanged,
  parseLaunchConfig,
  resolveEngineCommandPrefix,
} from "@/modules/community/launch-config";
import { parseStrictLaunchConfig } from "@/modules/community/launch-config-parse";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

function baseSubmission(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: "community-submission.v1",
    source_manifest_sha256: "a".repeat(64),
    artifact_id: "qwen3-8b-q4-k-m",
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 62.5,
    passed: 18,
    total: 20,
    pass_rate: 0.9,
    peak_mem_bytes: 8_000_000_000,
    hardware_label: "Apple M4 Max · 64GB",
    hardware_class: "apple-m4-max-64gb",
    ...overrides,
  };
}

describe("launch-config helpers & submission validation", () => {
  it("parses valid launch_config and strips credentials in helper", () => {
    const cfg = parseLaunchConfig({
      command: ["llama-server", "-m", "<model>", "--ctx-size", "8192", "-fa", "on"],
      startup_args: ["-fa", "on", "--api-key", "sk-secret", "--port", "8080"],
      context_size: 8192,
      gpu_layers: 99,
      threads: 8,
    });
    expect(cfg).toEqual({
      command: ["llama-server", "-m", "<model>", "--ctx-size", "8192", "-fa", "on"],
      startup_args: ["-fa", "on"],
      context_size: 8192,
      gpu_layers: 99,
      threads: 8,
    });
    expect(formatLaunchCommand(cfg)).toBe("llama-server -m <model> --ctx-size 8192 -fa on");
  });

  it("sanitizes env, request_params, and tuning in web helper while stripping secrets", () => {
    const cfg = parseLaunchConfig({
      startup_args: ["--kv-resident", "65536", "--kv-grow"],
      env: {
        STRATA_PIN_BY_NEED: " 1 ",
        OPENAI_API_KEY: "sk-drop-me",
        BAD_VAL: "sk-secret-value",
        bad_lower: "1",
      },
      request_params: {
        spec_min_p: 0.5,
        fast_path: true,
        profile: " balanced ",
        auth_token: "drop-me",
        bad_num: Number.NaN,
      },
      tuning: {
        source: "strata_auto",
        answer_class: "placement",
        mode: "thorough",
        gain_pct: 12.4,
      },
    });
    expect(cfg).toEqual({
      startup_args: ["--kv-resident", "65536", "--kv-grow"],
      env: { STRATA_PIN_BY_NEED: "1" },
      request_params: { spec_min_p: 0.5, fast_path: true, profile: "balanced" },
      tuning: {
        source: "strata_auto",
        answer_class: "placement",
        mode: "thorough",
        gain_pct: 12.4,
      },
    });

    expect(
      parseLaunchConfig({
        tuning: { source: "invalid_source", answer_class: "exact" },
      }),
    ).toBeNull();
  });

  it("formats Strata commands cleanly with unquoted <config> and optional sorted env prefix", () => {
    expect(
      formatLaunchCommand(
        {
          startup_args: ["--kv-resident", "65536", "--kv-grow"],
        },
        { engine: "strata" },
      ),
    ).toBe("python serve/server.py --engine strata --config <config> --kv-resident 65536 --kv-grow");

    expect(
      formatLaunchCommand(
        {
          startup_args: ["--kv-resident", "65536"],
          env: { STRATA_PIN_BY_NEED: "1", CUDA_OPT: "fast mode" },
        },
        { engine: "polystrata" },
      ),
    ).toBe(
      "CUDA_OPT='fast mode' STRATA_PIN_BY_NEED=1 python serve/server.py --engine strata --config <config> --kv-resident 65536",
    );

    expect(
      formatLaunchCommand({
        command: [
          "python",
          "serve/server.py",
          "--engine",
          "strata",
          "--config",
          "<config>",
          "--kv-grow",
        ],
        env: { STRATA_PIN_BY_NEED: "1" },
      }),
    ).toBe("STRATA_PIN_BY_NEED=1 python serve/server.py --engine strata --config <config> --kv-grow");

    // Env-only config without engine/command/args produces no runnable command.
    expect(formatLaunchCommand({ env: { STRATA_PIN_BY_NEED: "1" } })).toBeNull();
  });

  it("resolves Splash aliases and formats fallback and explicit Splash commands cleanly", () => {
    expect(resolveEngineCommandPrefix("splash")).toEqual({
      canonicalId: "splash",
      prefix: ["splash", "serve", "--model", "<model>"],
    });
    expect(resolveEngineCommandPrefix("splash-cli")).toEqual({
      canonicalId: "splash",
      prefix: ["splash", "serve", "--model", "<model>"],
    });
    expect(resolveEngineCommandPrefix("incoai-splash")).toEqual({
      canonicalId: "splash",
      prefix: ["splash", "serve", "--model", "<model>"],
    });

    expect(
      formatLaunchCommand(
        {
          startup_args: ["--kv-format", "nvfp4", "--weights", "auto", "--disable-ane"],
        },
        { engine: "splash", contextSize: 32768 },
      ),
    ).toBe("splash serve --model <model> --max-context 32768 --kv-format nvfp4 --weights auto --disable-ane");

    expect(
      formatLaunchCommand(
        { context_size: 16384, startup_args: ["--kv-format", "int8"] },
        { engine: "splash-cli" },
      ),
    ).toBe("splash serve --model <model> --max-context 16384 --kv-format int8");

    expect(
      formatLaunchCommand(
        { startup_args: ["--language-only", "--no-webui"] },
        { engine: "incoai-splash", contextSize: 8192 },
      ),
    ).toBe("splash serve --model <model> --max-context 8192 --language-only --no-webui");

    // Avoid duplicating --max-context when startup_args already carries it.
    expect(
      formatLaunchCommand(
        {
          context_size: 32768,
          startup_args: ["--max-context", "32768", "--kv-format", "nvfp4"],
        },
        { engine: "splash" },
      ),
    ).toBe("splash serve --model <model> --max-context 32768 --kv-format nvfp4");
    expect(
      formatLaunchCommand(
        { startup_args: ["--max-context=16384", "--kv-format", "int8"] },
        { engine: "splash", contextSize: 32768 },
      ),
    ).toBe("splash serve --model <model> --max-context=16384 --kv-format int8");

    // Explicit Splash command with HF model ref and --model-dir <model>.
    expect(
      formatLaunchCommand({
        command: [
          "splash",
          "serve",
          "--model",
          "unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M",
          "--model-dir",
          "<model>",
          "--max-context",
          "32768",
          "--kv-format",
          "nvfp4",
        ],
      }),
    ).toBe(
      "splash serve --model unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M --model-dir <model> --max-context 32768 --kv-format nvfp4",
    );

    // Lenient web parser preserves Splash flags while still stripping forbidden port/credential flags.
    const parsedSplash = parseLaunchConfig({
      startup_args: [
        "--kv-format",
        "int8",
        "--state-format",
        "bf16",
        "--weights",
        "auto",
        "--activations",
        "bf16",
        "--verify-rows",
        "all",
        "--max-concurrent-requests",
        "4",
        "--max-memory",
        "28G",
        "--disable-ane",
        "--language-only",
        "--no-webui",
        "--port",
        "8080",
        "--hf-token",
        "hf_secret",
      ],
      context_size: 32768,
    });
    expect(parsedSplash).toEqual({
      startup_args: [
        "--kv-format",
        "int8",
        "--state-format",
        "bf16",
        "--weights",
        "auto",
        "--activations",
        "bf16",
        "--verify-rows",
        "all",
        "--max-concurrent-requests",
        "4",
        "--max-memory",
        "28G",
        "--disable-ane",
        "--language-only",
        "--no-webui",
      ],
      context_size: 32768,
    });
  });

  it("parses splash_auto tuning metadata, formats Splash tuned commands, and preserves tuning in deep links", () => {
    const rawSplashTuned = {
      startup_args: [
        "--kv-format",
        "bf16",
        "--activations",
        "auto",
        "--ple-memory",
        "off",
      ],
      context_size: 32768,
      tuning: {
        source: "splash_auto",
        answer_class: "exact",
        mode: "quick",
        gain_pct: 14.2,
      },
    };
    const expectedSplashTuned = {
      startup_args: [
        "--kv-format",
        "bf16",
        "--activations",
        "auto",
        "--ple-memory",
        "off",
      ],
      context_size: 32768,
      tuning: {
        source: "splash_auto" as const,
        answer_class: "exact" as const,
        mode: "quick" as const,
        gain_pct: 14.2,
      },
    };

    expect(parseLaunchConfig(rawSplashTuned)).toEqual(expectedSplashTuned);
    expect(parseStrictLaunchConfig(rawSplashTuned)).toEqual(expectedSplashTuned);

    expect(formatLaunchCommand(expectedSplashTuned, { engine: "splash" })).toBe(
      "splash serve --model <model> --max-context 32768 --kv-format bf16 --activations auto --ple-memory off",
    );

    const splashAutoLink = buildInferYardDeepLink({
      artifactId: "qwen4-35b-a3b-ud-q4-k-m",
      modelTitle: "Qwen4 35B A3B",
      engine: "splash",
      contextSize: 32768,
      launchConfig: expectedSplashTuned,
    });
    expect(splashAutoLink).toBeTruthy();
    const parsed = new URL(splashAutoLink!);
    expect(parsed.searchParams.get("engine")).toBe("splash");
    expect(parsed.searchParams.get("context_size")).toBe("32768");
    expect(parsed.searchParams.get("tune_source")).toBe("splash_auto");
    expect(parsed.searchParams.get("tune_class")).toBe("exact");
    expect(parsed.searchParams.get("tune_mode")).toBe("quick");
    expect(parsed.searchParams.getAll("arg")).toEqual([
      "--kv-format",
      "bf16",
      "--activations",
      "auto",
      "--ple-memory",
      "off",
    ]);

    const edgeAccepted = parseCommunitySubmission(
      baseSubmission({
        engine: "splash",
        backend: "metal",
        launch_config: rawSplashTuned,
      }),
    );
    expect(edgeAccepted.launch_config).toEqual(expectedSplashTuned);
  });

  it("parses llama_cpp_auto, mlx_lm_auto, and vllm_auto tuning metadata, formats commands, and preserves deep links", () => {
    const rawLlamaCppTuned = {
      startup_args: ["-fa", "on", "--batch-size", "2048", "--ubatch-size", "512"],
      context_size: 16384,
      gpu_layers: 99,
      threads: 8,
      tuning: {
        source: "llama_cpp_auto",
        answer_class: "exact",
        mode: "quick",
        gain_pct: 18.5,
      },
    };
    const expectedLlamaCppTuned = {
      startup_args: ["-fa", "on", "--batch-size", "2048", "--ubatch-size", "512"],
      context_size: 16384,
      gpu_layers: 99,
      threads: 8,
      tuning: {
        source: "llama_cpp_auto" as const,
        answer_class: "exact" as const,
        mode: "quick" as const,
        gain_pct: 18.5,
      },
    };

    expect(parseLaunchConfig(rawLlamaCppTuned)).toEqual(expectedLlamaCppTuned);
    expect(parseStrictLaunchConfig(rawLlamaCppTuned)).toEqual(expectedLlamaCppTuned);
    expect(formatLaunchCommand(expectedLlamaCppTuned, { engine: "llama-cpp" })).toBe(
      "llama-server -m <model> --ctx-size 16384 --n-gpu-layers 99 --threads 8 -fa on --batch-size 2048 --ubatch-size 512",
    );

    const llamaCppLink = buildInferYardDeepLink({
      artifactId: "qwen3-8b-q4-k-m",
      modelTitle: "Qwen3 8B",
      engine: "llama-cpp",
      contextSize: 16384,
      launchConfig: expectedLlamaCppTuned,
    });
    expect(llamaCppLink).toBeTruthy();
    const llamaCppParsed = new URL(llamaCppLink!);
    expect(llamaCppParsed.searchParams.get("engine")).toBe("llama-cpp");
    expect(llamaCppParsed.searchParams.get("context_size")).toBe("16384");
    expect(llamaCppParsed.searchParams.get("gpu_layers")).toBe("99");
    expect(llamaCppParsed.searchParams.get("threads")).toBe("8");
    expect(llamaCppParsed.searchParams.get("tune_source")).toBe("llama_cpp_auto");
    expect(llamaCppParsed.searchParams.get("tune_class")).toBe("exact");
    expect(llamaCppParsed.searchParams.get("tune_mode")).toBe("quick");
    expect(llamaCppParsed.searchParams.getAll("arg")).toEqual([
      "-fa",
      "on",
      "--batch-size",
      "2048",
      "--ubatch-size",
      "512",
    ]);

    expect(
      parseCommunitySubmission(
        baseSubmission({
          engine: "llama-cpp",
          backend: "metal",
          launch_config: rawLlamaCppTuned,
        }),
      ).launch_config,
    ).toEqual(expectedLlamaCppTuned);

    const rawMlxLmTuned = {
      startup_args: ["--prompt-cache-size", "4", "--kv-bits", "8", "--kv-group-size", "64"],
      context_size: 32768,
      formal: true,
      tuning: {
        source: "mlx_lm_auto",
        answer_class: "quality",
        mode: "thorough",
        gain_pct: 11.3,
      },
    };
    const expectedMlxLmTuned = {
      startup_args: ["--prompt-cache-size", "4", "--kv-bits", "8", "--kv-group-size", "64"],
      context_size: 32768,
      formal: true,
      tuning: {
        source: "mlx_lm_auto" as const,
        answer_class: "quality" as const,
        mode: "thorough" as const,
        gain_pct: 11.3,
      },
    };

    expect(parseLaunchConfig(rawMlxLmTuned)).toEqual(expectedMlxLmTuned);
    expect(parseStrictLaunchConfig(rawMlxLmTuned)).toEqual(expectedMlxLmTuned);
    expect(formatLaunchCommand(expectedMlxLmTuned, { engine: "mlx-lm" })).toBe(
      "python -m mlx_lm.server --model <model> --prompt-cache-size 4 --kv-bits 8 --kv-group-size 64",
    );

    const mlxLmLink = buildInferYardDeepLink({
      artifactId: "qwen3-14b-mlx-4bit",
      modelTitle: "Qwen3 14B MLX",
      engine: "mlx-lm",
      contextSize: 32768,
      launchConfig: expectedMlxLmTuned,
    });
    expect(mlxLmLink).toBeTruthy();
    const mlxLmParsed = new URL(mlxLmLink!);
    expect(mlxLmParsed.searchParams.get("engine")).toBe("mlx-lm");
    expect(mlxLmParsed.searchParams.get("context_size")).toBe("32768");
    expect(mlxLmParsed.searchParams.get("formal")).toBe("1");
    expect(mlxLmParsed.searchParams.get("tune_source")).toBe("mlx_lm_auto");
    expect(mlxLmParsed.searchParams.get("tune_class")).toBe("quality");
    expect(mlxLmParsed.searchParams.get("tune_mode")).toBe("thorough");
    expect(mlxLmParsed.searchParams.getAll("arg")).toEqual([
      "--prompt-cache-size",
      "4",
      "--kv-bits",
      "8",
      "--kv-group-size",
      "64",
    ]);

    expect(
      parseCommunitySubmission(
        baseSubmission({
          engine: "mlx-lm",
          backend: "metal",
          launch_config: rawMlxLmTuned,
        }),
      ).launch_config,
    ).toEqual(expectedMlxLmTuned);

    const rawVllmTuned = {
      startup_args: [
        "--gpu-memory-utilization",
        "0.92",
        "--kv-cache-dtype",
        "fp8",
        "--enable-prefix-caching",
      ],
      context_size: 32768,
      tuning: {
        source: "vllm_auto",
        answer_class: "placement",
        mode: "thorough",
        gain_pct: 24.7,
      },
    };
    const expectedVllmTuned = {
      startup_args: [
        "--gpu-memory-utilization",
        "0.92",
        "--kv-cache-dtype",
        "fp8",
        "--enable-prefix-caching",
      ],
      context_size: 32768,
      tuning: {
        source: "vllm_auto" as const,
        answer_class: "placement" as const,
        mode: "thorough" as const,
        gain_pct: 24.7,
      },
    };

    expect(parseLaunchConfig(rawVllmTuned)).toEqual(expectedVllmTuned);
    expect(parseStrictLaunchConfig(rawVllmTuned)).toEqual(expectedVllmTuned);
    expect(formatLaunchCommand(expectedVllmTuned, { engine: "vllm" })).toBe(
      "vllm serve <model> --max-model-len 32768 --gpu-memory-utilization 0.92 --kv-cache-dtype fp8 --enable-prefix-caching",
    );

    const vllmLink = buildInferYardDeepLink({
      artifactId: "qwen3-32b-awq",
      modelTitle: "Qwen3 32B AWQ",
      engine: "vllm",
      contextSize: 32768,
      launchConfig: expectedVllmTuned,
    });
    expect(vllmLink).toBeTruthy();
    const vllmParsed = new URL(vllmLink!);
    expect(vllmParsed.searchParams.get("engine")).toBe("vllm");
    expect(vllmParsed.searchParams.get("context_size")).toBe("32768");
    expect(vllmParsed.searchParams.get("tune_source")).toBe("vllm_auto");
    expect(vllmParsed.searchParams.get("tune_class")).toBe("placement");
    expect(vllmParsed.searchParams.get("tune_mode")).toBe("thorough");
    expect(vllmParsed.searchParams.getAll("arg")).toEqual([
      "--gpu-memory-utilization",
      "0.92",
      "--kv-cache-dtype",
      "fp8",
      "--enable-prefix-caching",
    ]);

    expect(
      parseCommunitySubmission(
        baseSubmission({
          engine: "vllm",
          backend: "cuda",
          launch_config: rawVllmTuned,
        }),
      ).launch_config,
    ).toEqual(expectedVllmTuned);
  });

  it("pairs startup_args flags and values into scannable capped chips", () => {
    expect(
      formatStartupArgChips(["--kv-resident", "65536", "--kv-grow", "--gpu-layers", "-1", "--fa=on"]),
    ).toEqual({
      visible: ["--kv-resident 65536", "--kv-grow", "--gpu-layers -1", "--fa=on"],
      hiddenCount: 0,
      hiddenSummary: "",
    });

    expect(
      formatStartupArgChips(
        [
          "--a",
          "1",
          "--b",
          "2",
          "--c",
          "3",
          "--d",
          "4",
          "--e",
          "5",
          "--f",
          "6",
          "--g",
          "7",
          "--h",
        ],
        6,
      ),
    ).toEqual({
      visible: ["--a 1", "--b 2", "--c 3", "--d 4", "--e 5", "--f 6"],
      hiddenCount: 2,
      hiddenSummary: "--g 7 · --h",
    });
  });

  it("builds inferyard://launch deeplink with parameters, sorted env/req_param, and tuning", () => {
    const link = buildInferYardDeepLink({
      artifactId: "qwen3-8b-q4-k-m",
      modelTitle: "Qwen3 8B",
      engine: "llama-cpp",
      launchConfig: {
        context_size: 8192,
        gpu_layers: 99,
        threads: 8,
        startup_args: ["-fa", "on"],
      },
    });
    expect(link).toContain("inferyard://launch?");
    expect(link).toContain("artifact_id=qwen3-8b-q4-k-m");
    expect(link).toContain("engine=llama-cpp");
    expect(link).toContain("context_size=8192");
    expect(link).toContain("gpu_layers=99");
    expect(link).toContain("arg=-fa&arg=on");

    const strataLink = buildInferYardDeepLink({
      artifactId: "qwen3-32b-strata",
      modelTitle: "Qwen3 32B",
      engine: "strata",
      launchConfig: {
        startup_args: ["--kv-resident", "65536", "--kv-grow"],
        env: { STRATA_PIN_BY_NEED: "1", A_MODE: "fast" },
        request_params: { spec_min_p: 0.5, draft_steps: 4, fast_path: true },
        tuning: {
          source: "strata_auto",
          answer_class: "placement",
          mode: "thorough",
          gain_pct: 12,
        },
      },
    });
    expect(strataLink).toBeTruthy();
    const parsed = new URL(strataLink!);
    expect(parsed.searchParams.getAll("arg")).toEqual(["--kv-resident", "65536", "--kv-grow"]);
    expect(parsed.searchParams.getAll("env")).toEqual(["A_MODE=fast", "STRATA_PIN_BY_NEED=1"]);
    expect(parsed.searchParams.getAll("req_param")).toEqual([
      "draft_steps=4",
      "fast_path=true",
      "spec_min_p=0.5",
    ]);
    expect(parsed.searchParams.get("tune_source")).toBe("strata_auto");
    expect(parsed.searchParams.get("tune_class")).toBe("placement");
    expect(parsed.searchParams.get("tune_mode")).toBe("thorough");

    const splashLink = buildInferYardDeepLink({
      artifactId: "qwen4-35b-a3b-ud-q4-k-m",
      modelTitle: "Qwen4 35B A3B",
      engine: "splash",
      contextSize: 32768,
      launchConfig: {
        context_size: 32768,
        startup_args: ["--kv-format", "nvfp4", "--weights", "auto", "--disable-ane"],
      },
    });
    expect(splashLink).toBeTruthy();
    const splashParsed = new URL(splashLink!);
    expect(splashParsed.searchParams.get("artifact_id")).toBe("qwen4-35b-a3b-ud-q4-k-m");
    expect(splashParsed.searchParams.get("title")).toBe("Qwen4 35B A3B");
    expect(splashParsed.searchParams.get("engine")).toBe("splash");
    expect(splashParsed.searchParams.get("context_size")).toBe("32768");
    expect(splashParsed.searchParams.getAll("arg")).toEqual([
      "--kv-format",
      "nvfp4",
      "--weights",
      "auto",
      "--disable-ane",
    ]);

    const splashTunedLink = buildInferYardDeepLink({
      artifactId: "qwen4-35b-a3b-ud-q4-k-m",
      modelTitle: "Qwen4 35B A3B",
      engine: "splash",
      contextSize: 32768,
      launchConfig: {
        context_size: 32768,
        startup_args: ["--kv-format", "bf16", "--activations", "auto", "--ple-memory", "off"],
        tuning: {
          source: "splash_auto",
          answer_class: "placement",
          mode: "thorough",
          gain_pct: 9.6,
        },
      },
    });
    expect(splashTunedLink).toBeTruthy();
    const splashTunedParsed = new URL(splashTunedLink!);
    expect(splashTunedParsed.searchParams.get("engine")).toBe("splash");
    expect(splashTunedParsed.searchParams.get("tune_source")).toBe("splash_auto");
    expect(splashTunedParsed.searchParams.get("tune_class")).toBe("placement");
    expect(splashTunedParsed.searchParams.get("tune_mode")).toBe("thorough");
    expect(splashTunedParsed.searchParams.getAll("arg")).toEqual([
      "--kv-format",
      "bf16",
      "--activations",
      "auto",
      "--ple-memory",
      "off",
    ]);
  });

  it("accepts valid launch_config in edge submit validator and rejects credentials", () => {
    const ok = parseCommunitySubmission(
      baseSubmission({
        launch_config: {
          command: ["llama-server", "-m", "<model>", "-fa", "on"],
          startup_args: ["-fa", "on"],
          context_size: 8192,
          gpu_layers: 99,
          env: { STRATA_PIN_BY_NEED: "1" },
          request_params: { spec_min_p: 0.5 },
          tuning: { source: "strata_auto", answer_class: "exact", mode: "quick", gain_pct: 8.4 },
        },
      }),
    );
    expect(ok.launch_config).toEqual({
      command: ["llama-server", "-m", "<model>", "-fa", "on"],
      startup_args: ["-fa", "on"],
      context_size: 8192,
      gpu_layers: 99,
      env: { STRATA_PIN_BY_NEED: "1" },
      request_params: { spec_min_p: 0.5 },
      tuning: { source: "strata_auto", answer_class: "exact", mode: "quick", gain_pct: 8.4 },
    });

    expect(() =>
      parseCommunitySubmission(
        baseSubmission({
          launch_config: {
            startup_args: ["--api-key", "sk-leak"],
          },
        }),
      ),
    ).toThrow("launch_config_credentials_forbidden");

    expect(() =>
      parseCommunitySubmission(
        baseSubmission({
          launch_config: {
            env: { OPENAI_API_KEY: "abc" },
          },
        }),
      ),
    ).toThrow("launch_config_credentials_forbidden");
  });

  it("blocks loader env vars, local paths, and over-byte-limit UTF-8 values across Edge, Zod, and display parser", () => {
    const invalidConfigs = [
      { env: { PYTHONINSPECT: "1" } },
      { env: { LD_PRELOAD: "libhack.so" } },
      { env: { DYLD_CUSTOM_FLAG: "1" } },
      { env: { STRATA_DIR: "/opt/strata" } },
      { env: { STRATA_CACHE: "~/cache" } },
      { env: { STRATA_WIN: "C:\\strata\\cfg" } },
      { env: { STRATA_UTF8: "测".repeat(43) } },
      { request_params: { profile: "/opt/strata/profile" } },
      { request_params: { model_ref: "weights.gguf" } },
      { request_params: { profile: "测评".repeat(12) } },
      { request_params: { pythoninspect: "1" } },
    ];
    for (const launch_config of invalidConfigs) {
      expect(() => parseCommunitySubmission(baseSubmission({ launch_config }))).toThrow(
        "invalid_launch_config",
      );
      expect(() => parseStrictLaunchConfig(launch_config)).toThrow("invalid_launch_config");
      expect(parseLaunchConfig(launch_config)).toBeNull();
    }

    const validBoundary = {
      env: { STRATA_TAG: "测".repeat(42) },
      request_params: { profile: "测".repeat(21) },
    };
    expect(parseCommunitySubmission(baseSubmission({ launch_config: validBoundary })).launch_config)
      .toEqual(validBoundary);
    expect(parseStrictLaunchConfig(validBoundary)).toEqual(validBoundary);
    expect(parseLaunchConfig(validBoundary)).toEqual(validBoundary);
  });

  it("validates and sanitizes tuning base_tps, tuned_tps, and changed_* fields across strict and lenient parsers", () => {
    const rawRichTuning = {
      startup_args: ["--kv-grow", "--batch-mtp", "--threads", "12"],
      env: { STRATA_METAL_FAST_MATMUL: "1" },
      request_params: { spec_min_p: 0.5 },
      tuning: {
        source: "strata_auto",
        answer_class: "exact",
        mode: "thorough",
        gain_pct: 24.6,
        base_tps: 38.7,
        tuned_tps: 48.2,
        changed_args: ["--kv-grow", "--batch-mtp", "--kv-grow", " -t "],
        changed_env: ["STRATA_METAL_FAST_MATMUL", "STRATA_METAL_FAST_MATMUL"],
        changed_request_params: ["spec_min_p", "spec_min_p"],
      },
    };
    const expectedRichTuning = {
      startup_args: ["--kv-grow", "--batch-mtp", "--threads", "12"],
      env: { STRATA_METAL_FAST_MATMUL: "1" },
      request_params: { spec_min_p: 0.5 },
      tuning: {
        source: "strata_auto" as const,
        answer_class: "exact" as const,
        mode: "thorough" as const,
        gain_pct: 24.6,
        base_tps: 38.7,
        tuned_tps: 48.2,
        changed_args: ["--kv-grow", "--batch-mtp", "-t"],
        changed_env: ["STRATA_METAL_FAST_MATMUL"],
        changed_request_params: ["spec_min_p"],
      },
    };

    expect(parseLaunchConfig(rawRichTuning)).toEqual(expectedRichTuning);
    expect(parseStrictLaunchConfig(rawRichTuning)).toEqual(expectedRichTuning);
    expect(
      parseCommunitySubmission(baseSubmission({ engine: "strata", launch_config: rawRichTuning }))
        .launch_config,
    ).toEqual(expectedRichTuning);

    // Lenient parser drops invalid tuning sub-fields while retaining valid ones.
    const lenientMixed = parseLaunchConfig({
      tuning: {
        source: "llama_cpp_auto",
        base_tps: 0,
        tuned_tps: 100001,
        changed_args: [
          "--flash-attn",
          "--api-key",
          "--port",
          "--my-secret-flag",
          "not-a-flag",
          "--flash-attn",
          "-ctk",
        ],
        changed_env: ["GGML_METAL_FUSION", "OPENAI_API_KEY", "LD_PRELOAD", "bad_lower"],
        changed_request_params: ["temperature", "auth_token", "pythoninspect", "UPPER"],
      },
    });
    expect(lenientMixed).toEqual({
      tuning: {
        source: "llama_cpp_auto",
        changed_args: ["--flash-attn", "-ctk"],
        changed_env: ["GGML_METAL_FUSION"],
        changed_request_params: ["temperature"],
      },
    });

    // Strict parsers reject invalid bounds/formats and credentials.
    const invalidStrict = [
      { tuning: { source: "strata_auto", base_tps: 0 } },
      { tuning: { source: "strata_auto", base_tps: -5 } },
      { tuning: { source: "strata_auto", base_tps: 100000.1 } },
      { tuning: { source: "strata_auto", tuned_tps: Number.NaN } },
      { tuning: { source: "strata_auto", changed_args: ["kv-grow"] } },
      { tuning: { source: "strata_auto", changed_args: ["--port"] } },
      { tuning: { source: "strata_auto", changed_args: ["--ctx-size"] } },
      {
        tuning: {
          source: "strata_auto",
          changed_args: Array.from({ length: 17 }, (_, i) => `--flag-${i}`),
        },
      },
      { tuning: { source: "strata_auto", changed_env: ["DYLD_INSERT_LIBRARIES"] } },
      { tuning: { source: "strata_auto", changed_env: ["lower_var"] } },
      {
        tuning: {
          source: "strata_auto",
          changed_env: Array.from({ length: 9 }, (_, i) => `OPT_${i}`),
        },
      },
      { tuning: { source: "strata_auto", changed_request_params: ["BAD_UPPER"] } },
      {
        tuning: {
          source: "strata_auto",
          changed_request_params: Array.from({ length: 9 }, (_, i) => `param_${i}`),
        },
      },
    ];
    for (const launch_config of invalidStrict) {
      expect(() => parseStrictLaunchConfig(launch_config)).toThrow("invalid_launch_config");
      expect(() => parseCommunitySubmission(baseSubmission({ launch_config }))).toThrow(
        "invalid_launch_config",
      );
    }

    const credentialStrict = [
      { tuning: { source: "strata_auto", changed_args: ["--api-key"] } },
      { tuning: { source: "strata_auto", changed_args: ["-k"] } },
      { tuning: { source: "strata_auto", changed_args: ["--custom-token-opt"] } },
      { tuning: { source: "strata_auto", changed_env: ["OPENAI_API_KEY"] } },
      { tuning: { source: "strata_auto", changed_request_params: ["auth_token"] } },
    ];
    for (const launch_config of credentialStrict) {
      expect(() => parseStrictLaunchConfig(launch_config)).toThrow(
        "launch_config_credentials_forbidden",
      );
      expect(() => parseCommunitySubmission(baseSubmission({ launch_config }))).toThrow(
        "launch_config_credentials_forbidden",
      );
    }
  });

  it("extracts flags, matches core/arg tuning diffs with aliases, and orders changed chips first", () => {
    expect(extractStartupArgFlag("--kv-resident 65536")).toBe("--kv-resident");
    expect(extractStartupArgFlag("--fa=on")).toBe("--fa");
    expect(extractStartupArgFlag("-fa on")).toBe("-fa");
    expect(extractStartupArgFlag("positional")).toBeNull();

    expect(isStartupArgChipChanged("-fa on", ["--flash-attn"])).toBe(true);
    expect(isStartupArgChipChanged("--flash-attn on", ["-fa"])).toBe(true);
    expect(isStartupArgChipChanged("--cache-type-k q8_0", ["-ctk"])).toBe(true);
    expect(isStartupArgChipChanged("--kv-grow", ["--batch-mtp"])).toBe(false);

    expect(isCoreParamChanged("gpu_layers", ["-ngl"])).toBe(true);
    expect(isCoreParamChanged("gpu_layers", ["--n-gpu-layers"])).toBe(true);
    expect(isCoreParamChanged("gpu_layers", ["--gpu-layers"])).toBe(true);
    expect(isCoreParamChanged("gpu_layers", ["--threads"])).toBe(false);
    expect(isCoreParamChanged("threads", ["-t"])).toBe(true);
    expect(isCoreParamChanged("threads", ["--threads"])).toBe(true);
    expect(isCoreParamChanged("threads", undefined)).toBe(false);

    expect(
      countTuningChanges({
        source: "strata_auto",
        changed_args: ["--kv-grow", "--batch-mtp"],
        changed_env: ["STRATA_PIN"],
        changed_request_params: ["spec_min_p"],
      }),
    ).toBe(4);
    expect(countTuningChanges(undefined)).toBe(0);

    const diffSummary = formatStartupArgChipsWithDiff(
      [
        "--unchanged-a",
        "1",
        "--unchanged-b",
        "2",
        "--kv-grow",
        "--unchanged-c",
        "3",
        "-fa",
        "on",
        "--unchanged-d",
        "4",
        "--unchanged-e",
        "5",
      ],
      ["--flash-attn", "--kv-grow"],
      4,
    );
    expect(diffSummary).toEqual({
      visible: [
        { text: "--kv-grow", changed: true },
        { text: "-fa on", changed: true },
        { text: "--unchanged-a 1", changed: false },
        { text: "--unchanged-b 2", changed: false },
      ],
      hiddenCount: 3,
      hiddenSummary: "--unchanged-c 3 · --unchanged-d 4 · --unchanged-e 5",
      changedCount: 2,
    });
  });

  it("blocks secret CLI flags, expanded credential tokens, and local paths in command/startup_args/env", () => {
    const credentialPayloads = [
      { command: ["llama-server", "--openai-api-key=live-secret-999"] },
      { startup_args: ["--hf_token=hf_liveSecretToken123456"] },
      { startup_args: ["--access-token=ghp_1234567890abcdefghij"] },
      { startup_args: ["--client-secret", "supersecret"] },
      { env: { CUSTOM_PROVIDER: "ghp_1234567890abcdefghij" } },
      { env: { GITHUB_FINE: "github_pat_11ABCDEF0123456789" } },
      { env: { HF_HUB_VAR: "hf_liveSecretToken123456" } },
      { env: { CUSTOM_HEADER: "Bearer tok-live-999" } },
      { env: { SESSION_DATA: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.sig12345" } },
    ];
    for (const launch_config of credentialPayloads) {
      expect(() => parseCommunitySubmission(baseSubmission({ launch_config }))).toThrow(
        "launch_config_credentials_forbidden",
      );
      expect(() => parseStrictLaunchConfig(launch_config)).toThrow(
        "launch_config_credentials_forbidden",
      );
    }

    const localPathPayloads = [
      { command: ["llama-server", "-m", "/Users/alice/private/secret-model.gguf"] },
      { command: ["/usr/local/bin/llama-server", "-m", "<model>"] },
      { startup_args: ["--config=/etc/strata/prod.json"] },
      { startup_args: ["~/models/private.gguf"] },
      { startup_args: ["C:\\Users\\alice\\weights.bin"] },
      { startup_args: ["../secret/file"] },
    ];
    for (const launch_config of localPathPayloads) {
      expect(() => parseCommunitySubmission(baseSubmission({ launch_config }))).toThrow(
        "invalid_launch_config",
      );
      expect(() => parseStrictLaunchConfig(launch_config)).toThrow("invalid_launch_config");
    }

    // Legitimate token-count flags and sanitized placeholders remain accepted.
    const safeTokenFlags = {
      command: ["llama-server", "-m", "<model>", "--max-tokens", "4096"],
      startup_args: ["--max-num-batched-tokens", "8192", "--draft-tokens", "4"],
    };
    expect(parseCommunitySubmission(baseSubmission({ launch_config: safeTokenFlags })).launch_config)
      .toEqual(safeTokenFlags);
    expect(parseStrictLaunchConfig(safeTokenFlags)).toEqual(safeTokenFlags);
    expect(parseLaunchConfig(safeTokenFlags)).toEqual(safeTokenFlags);
  });

  it("consumes dash-prefixed secret values after credential flags, blocks --host/-H, and avoids duplicate aliased flags", () => {
    const parsedDashSecret = parseLaunchConfig({
      command: ["llama-server", "--api-key", "-secret-token-xyz", "-m", "<model>"],
      startup_args: ["--client-secret", "-rawval", "--api-key=inline", "-fa", "on"],
    });
    expect(parsedDashSecret).toEqual({
      command: ["llama-server", "-m", "<model>"],
      startup_args: ["-fa", "on"],
    });

    for (const badArgs of [
      ["--host", "0.0.0.0"],
      ["-H", "0.0.0.0"],
      ["--host=0.0.0.0"],
    ]) {
      expect(() => parseStrictLaunchConfig({ startup_args: badArgs })).toThrow(
        "invalid_launch_config",
      );
      expect(() =>
        parseCommunitySubmission(baseSubmission({ launch_config: { startup_args: badArgs } })),
      ).toThrow("invalid_launch_config");
    }

    const deepLink = buildInferYardDeepLink({
      artifactId: "qwen3-8b",
      engine: "llama-cpp",
      launchConfig: {
        context_size: 8192,
        startup_args: ["--host", "0.0.0.0", "-H", "0.0.0.0", "-fa", "on"],
      },
    });
    expect(deepLink).toBeTruthy();
    const deepLinkUrl = new URL(deepLink!);
    expect(deepLinkUrl.searchParams.getAll("arg")).toEqual(["-fa", "on"]);

    expect(
      formatLaunchCommand(
        { gpu_layers: 50, threads: 4, context_size: 8192, startup_args: ["-ngl", "99", "-t", "8", "-c", "4096"] },
        { engine: "llama-cpp" },
      ),
    ).toBe("llama-server -m <model> -ngl 99 -t 8 -c 4096");
    expect(
      formatLaunchCommand(
        { context_size: 32768, startup_args: ["--max-ctx", "16384", "--kv-format", "int8"] },
        { engine: "splash" },
      ),
    ).toBe("splash serve --model <model> --max-ctx 16384 --kv-format int8");
  });

  it("allows legitimate vLLM --tokenizer* flags while still blocking secret/credential tokenizer and token flags", () => {
    const validVllmTokenizerConfig = {
      command: [
        "vllm",
        "serve",
        "<model>",
        "--tokenizer-mode",
        "auto",
        "--tokenizer",
        "Qwen/Qwen3-8B",
        "--tokenizer-revision",
        "main",
        "--skip-tokenizer-init",
      ],
      startup_args: [
        "--tokenizer-mode",
        "auto",
        "--tokenizer",
        "Qwen/Qwen3-8B",
        "--tokenizer-revision",
        "main",
        "--skip-tokenizer-init",
      ],
      env: { TOKENIZERS_PARALLELISM: "false" },
      tuning: {
        source: "vllm_auto" as const,
        changed_args: ["--tokenizer-mode", "--skip-tokenizer-init"],
        changed_env: ["TOKENIZERS_PARALLELISM"],
      },
    };

    expect(
      parseCommunitySubmission(
        baseSubmission({ engine: "vllm", backend: "cuda", launch_config: validVllmTokenizerConfig }),
      ).launch_config,
    ).toEqual(validVllmTokenizerConfig);
    expect(parseStrictLaunchConfig(validVllmTokenizerConfig)).toEqual(validVllmTokenizerConfig);
    expect(parseLaunchConfig(validVllmTokenizerConfig)).toEqual(validVllmTokenizerConfig);

    const deepLink = buildInferYardDeepLink({
      artifactId: "qwen3-8b-vllm",
      engine: "vllm",
      launchConfig: validVllmTokenizerConfig,
    });
    expect(deepLink).toBeTruthy();
    const parsedLink = new URL(deepLink!);
    expect(parsedLink.searchParams.getAll("arg")).toEqual([
      "--tokenizer-mode",
      "auto",
      "--tokenizer",
      "Qwen/Qwen3-8B",
      "--tokenizer-revision",
      "main",
      "--skip-tokenizer-init",
    ]);
    expect(parsedLink.searchParams.getAll("env")).toEqual(["TOKENIZERS_PARALLELISM=false"]);

    const rejectedSecrets = [
      { startup_args: ["--tokenizer-auth-token", "secret123"] },
      { startup_args: ["--tokenizer-api-key=secret123"] },
      { startup_args: ["--tokenizer-token", "secret123"] },
      { startup_args: ["--hf-token", "secret123"] },
      { startup_args: ["--hf_token", "secret123"] },
      { startup_args: ["--token", "secret123"] },
      { startup_args: ["--api-key", "secret123"] },
      { env: { TOKENIZER_API_KEY: "secret123" } },
      { env: { TOKENIZER_AUTH_TOKEN: "secret123" } },
      { tuning: { source: "vllm_auto", changed_args: ["--tokenizer-auth-token"] } },
      { tuning: { source: "vllm_auto", changed_args: ["--tokenizer-api-key"] } },
    ];
    for (const launch_config of rejectedSecrets) {
      expect(() =>
        parseCommunitySubmission(baseSubmission({ engine: "vllm", backend: "cuda", launch_config })),
      ).toThrow("launch_config_credentials_forbidden");
      expect(() => parseStrictLaunchConfig(launch_config)).toThrow(
        "launch_config_credentials_forbidden",
      );
      const lenient = parseLaunchConfig(launch_config);
      expect(lenient?.startup_args).toBeUndefined();
      expect(lenient?.env).toBeUndefined();
      expect(lenient?.tuning?.changed_args).toBeUndefined();
    }
  });
});
