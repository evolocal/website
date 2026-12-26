import { describe, expect, it } from "vitest";

import {
  communitySubmissionInputSchema,
  isAcceptableSvg as isAcceptableSvgZod,
} from "@/modules/community/contracts";
import {
  isAcceptableSvg as isAcceptableSvgEdge,
  parseCommunitySubmission,
} from "../supabase/functions/inferyard-submit/validate";

const basePayload = {
  schema_version: "community-submission.v1" as const,
  source_manifest_sha256: "a".repeat(64),
  artifact_id: "model-qwen3-8b-q4",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off" as const,
  speed_metric: "decode_tps" as const,
  speed_tps: 62.5,
  passed: 110,
  total: 120,
  pass_rate: 0.9167,
  peak_mem_bytes: 6_200_000_000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "apple-m4-max-64g",
};

function expectBothAccept(payload: Record<string, unknown>) {
  const edgeOut = parseCommunitySubmission(payload);
  const zodOut = communitySubmissionInputSchema.parse(payload);
  expect(edgeOut).toEqual(zodOut);
  return edgeOut;
}

function expectBothReject(payload: Record<string, unknown>, edgeError?: string) {
  expect(communitySubmissionInputSchema.safeParse(payload).success).toBe(false);
  if (edgeError) {
    expect(() => parseCommunitySubmission(payload)).toThrow(edgeError);
  } else {
    expect(() => parseCommunitySubmission(payload)).toThrow();
  }
}

describe("inferyard-submit cross-field & normalization validation parity", () => {
  it("enforces all-or-nothing passed/total/pass_rate, bounds, tolerance, and category_scores gate", () => {
    expectBothAccept({
      ...basePayload,
      passed: 0,
      total: 10,
      pass_rate: 0,
    });
    expectBothAccept({
      ...basePayload,
      passed: 10,
      total: 10,
      pass_rate: 1,
    });
    // Exact 1e-4 boundary where 0.3001 - 0.3 has IEEE-754 rounding noise.
    expectBothAccept({
      ...basePayload,
      passed: 3,
      total: 10,
      pass_rate: 0.3001,
    });
    expectBothAccept({
      ...basePayload,
      passed: null,
      total: null,
      pass_rate: null,
      category_scores: {},
    });

    const partialNulls = [
      { passed: 10, total: null, pass_rate: null },
      { passed: null, total: 10, pass_rate: null },
      { passed: null, total: null, pass_rate: 0.5 },
      { passed: 10, total: 20, pass_rate: null },
      { passed: 10, total: null, pass_rate: 0.5 },
      { passed: null, total: 20, pass_rate: 0.5 },
    ];
    for (const patch of partialNulls) {
      expectBothReject({ ...basePayload, ...patch }, "inconsistent_quality_metrics");
    }

    expectBothReject({ ...basePayload, passed: 121, total: 120, pass_rate: 1 }, "invalid_passed");
    expectBothReject({ ...basePayload, passed: 110, total: 120, pass_rate: 0.916 }, "invalid_pass_rate");
    expectBothReject({ ...basePayload, passed: 1, total: 2, pass_rate: 0.5002 }, "invalid_pass_rate");
    expectBothReject(
      {
        ...basePayload,
        passed: null,
        total: null,
        pass_rate: null,
        category_scores: { os_windows: { passed: 6, total: 10, pass_rate: 0.6 } },
      },
      "category_scores_require_quality",
    );
  });

  it("enforces category_scores per-entry pass_rate tolerance", () => {
    expectBothAccept({
      ...basePayload,
      suite: "zh-os-ops",
      bundle_version: "1.0.0",
      passed: 2,
      total: 3,
      pass_rate: 0.6667,
      category_scores: {
        os_windows: { passed: 2, total: 3, pass_rate: 0.6667 },
      },
    });

    expectBothReject(
      {
        ...basePayload,
        suite: "zh-os-ops",
        bundle_version: "1.0.0",
        category_scores: {
          os_windows: { passed: 6, total: 10, pass_rate: 0.65 },
        },
      },
      "invalid_category_scores",
    );
    expectBothReject(
      {
        ...basePayload,
        suite: "zh-os-ops",
        bundle_version: "1.0.0",
        category_scores: {
          os_linux: { passed: 1, total: 10, pass_rate: 0.1005 },
        },
      },
      "invalid_category_scores",
    );
  });

  it("enforces latency_p95_ms >= latency_p50_ms when both are present", () => {
    expectBothAccept({ ...basePayload, latency_p50_ms: 1000, latency_p95_ms: 1000 });
    expectBothAccept({ ...basePayload, latency_p50_ms: 1000, latency_p95_ms: 2500.5 });
    expectBothAccept({ ...basePayload, latency_p50_ms: 1000, latency_p95_ms: null });
    expectBothAccept({ ...basePayload, latency_p50_ms: null, latency_p95_ms: 2500.5 });

    expectBothReject(
      { ...basePayload, latency_p50_ms: 1000, latency_p95_ms: 999.9 },
      "invalid_latency_p95_ms",
    );
  });

  it("enforces speed_tps consistency with the selected speed_metric field", () => {
    expectBothAccept({
      ...basePayload,
      speed_metric: "decode_tps",
      speed_tps: 62.5,
      decode_tps: 62.505,
      output_tps: 40.0,
    });
    expectBothAccept({
      ...basePayload,
      speed_metric: "output_tps",
      speed_tps: 40.0,
      decode_tps: 62.5,
      output_tps: 40.003,
    });
    expectBothAccept({
      ...basePayload,
      speed_metric: "decode_tps",
      speed_tps: 0.5,
      decode_tps: 0.5009,
    });
    expectBothAccept({
      ...basePayload,
      speed_metric: "decode_tps",
      speed_tps: 62.5,
      decode_tps: null,
      output_tps: 40.0,
    });

    expectBothReject(
      {
        ...basePayload,
        speed_metric: "decode_tps",
        speed_tps: 62.5,
        decode_tps: 62.6,
        output_tps: 62.5,
      },
      "inconsistent_speed_tps",
    );
    expectBothReject(
      {
        ...basePayload,
        speed_metric: "output_tps",
        speed_tps: 40.0,
        decode_tps: 40.0,
        output_tps: 41.0,
      },
      "inconsistent_speed_tps",
    );
  });

  it("normalizes valid engine, backend, and hardware_class values without rejecting real clients", () => {
    const normalized = expectBothAccept({
      ...basePayload,
      engine: " Llama-CPP ",
      backend: " Metal,  CPU ",
      hardware_class: " Apple-M4-Max-64G ",
    });
    expect(normalized).toMatchObject({
      engine: "llama-cpp",
      backend: "metal, cpu",
      hardware_class: "apple-m4-max-64g",
    });

    const validCombos = [
      { engine: "llama.cpp", backend: "cuda", hardware_class: "nvidia-rtx-4090-24gb" },
      { engine: "llama_cpp_b11146_v1", backend: "hip", hardware_class: "amd-rx-7900-xtx" },
      { engine: "prism_llama_server_v1", backend: "rocm", hardware_class: "unknown" },
      { engine: "mlx-lm", backend: "metal", hardware_class: "apple-m5-pro-64gb" },
      { engine: "omlx", backend: "metal", hardware_class: "m4-max" },
      { engine: "splash", backend: "metal", hardware_class: "apple-m4-max-64gb" },
      { engine: "vllm-metal", backend: "cuda + cpu", hardware_class: "linux-x86-64" },
      { engine: "strata-poly", backend: "cuda / cpu", hardware_class: "华为-昇腾-910B" },
      { engine: "unknown", backend: "vulkan|cpu", hardware_class: "intel-arc-a770" },
    ];
    for (const combo of validCombos) {
      expectBothAccept({ ...basePayload, ...combo });
    }

    for (const badEngine of ["llama cpp", "-llama", "llama<script>", "llama;drop", "a".repeat(65)]) {
      expectBothReject({ ...basePayload, engine: badEngine }, "invalid_engine");
    }
    for (const badBackend of [
      "metal,",
      ",metal",
      "cuda++cpu",
      "metal cpu",
      "metal;drop",
      "<svg>",
      "a,b,c,d,e,f,g",
    ]) {
      expectBothReject({ ...basePayload, backend: badBackend }, "invalid_backend");
    }
    for (const badHw of [
      "apple m4 max",
      "apple--m4",
      "-apple-m4",
      "apple-m4-",
      "apple/m4",
      "<script>",
      "a".repeat(121),
    ]) {
      expectBothReject({ ...basePayload, hardware_class: badHw }, "invalid_hardware_class");
    }
  });
});

describe("isAcceptableSvg hardening parity", () => {
  function expectSvg(svg: string, expected: boolean) {
    expect(isAcceptableSvgEdge(svg), `edge: ${svg}`).toBe(expected);
    expect(isAcceptableSvgZod(svg), `zod: ${svg}`).toBe(expected);
  }

  it("accepts normal animated SVGs and benign text/attributes without false positives", () => {
    const validSvgs = [
      '<?xml version="1.0" encoding="UTF-8"?>\n<svg version="1.1" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><!-- pelican --><defs><circle id="wheel" r="20"/></defs><style>.spin { animation: spin 2s linear infinite; }</style><g class="spin" direction="ltr" stroke-linejoin="round"><use xlink:href="#wheel"/><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="2s" repeatCount="indefinite"/></g><text font-size="12">Pelican on bike: one=2, onclick=3, script note, javascript: text, 1 < 2 && 3 > 2</text></svg>',
      '<svg:svg viewBox="0 0 10 10"><svg:style/><svg:path d="M0 0 L10 10" orientation="auto"/></svg:svg>',
      '<svg viewBox="0 0 10 10"><title>Action=ride on=wheel</title><rect width="10" height="10"/></svg>',
    ];
    for (const svg of validSvgs) {
      expectSvg(svg, true);
    }
  });

  it("rejects DOCTYPE/ENTITY, script/foreignObject tags, event handlers, and javascript: payloads", () => {
    const unsafeSvgs = [
      '<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>',
      "<svg><script>alert(1)</script></svg>",
      '<svg><SCRIPT type="text/javascript">alert(1)</SCRIPT></svg>',
      "<svg><svg:script>alert(1)</svg:script></svg>",
      '<svg><foreignObject width="10" height="10"><div>x</div></foreignObject></svg>',
      "<svg><foreignobject><body/></foreignobject></svg>",
      "<svg><svg:foreignObject><body/></svg:foreignObject></svg>",
      '<svg onload="alert(1)"></svg>',
      "<svg/onload=alert(1)></svg>",
      '<svg><rect onclick = "alert(1)"/></svg>',
      '<svg><rect x=">" onerror="alert(1)"/></svg>',
      '<svg><animate onbegin="alert(1)"/></svg>',
      '<svg><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>',
      '<svg><a xlink:href="  JaVaScRiPt:alert(1)">x</a></svg>',
      '<svg><a href="&#106;avascript:alert(1)">x</a></svg>',
      '<svg><a href="&#x6a;avascript:alert(1)">x</a></svg>',
      '<svg><a href="java&#x09;script:alert(1)">x</a></svg>',
      '<svg><a href="javascript&colon;alert(1)">x</a></svg>',
      '<svg><animate attributeName="href" values="#a;javascript:alert(1)"/></svg>',
      "<svg><style>a { background: url(javascript:alert(1)); }</style></svg>",
      "<svg><!--><script>alert(1)</script></svg>",
      "<svg><!---><script>alert(1)</script></svg>",
      "<svg><!--><img src=x onerror=alert(1)></svg>",
      "<svg><style></style/><script>alert(1)</script></svg>",
      "<svg><style></style x><foreignObject><body onload=alert(1)/></foreignObject></svg>",
      '<svg xmlns="http://www.w3.org/2000/svg"><style><script>alert(1)</script></style></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><style><foreignObject><body onload="alert(1)"/></foreignObject></style></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><style><image href="x" onerror="alert(1)"/></style></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><use href="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+#a"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onbegin" to="alert(1)"/></svg>',
      '<?xml-stylesheet type="text/xsl" href="https://evil.example/x.xsl"?><svg xmlns="http://www.w3.org/2000/svg"/>',
      '<?xml-stylesheet type="text/xsl" href="javascript:alert(1)"?><svg xmlns="http://www.w3.org/2000/svg"/>',
      '<svg xmlns="http://www.w3.org/2000/svg"><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"/></svg>',
      "<!-- <svg> -->",
      "<!-- <svg> --><div>not an svg at all</div>",
    ];
    for (const svg of unsafeSvgs) {
      expectSvg(svg, false);
    }
  });
});

describe("launch_config env, request_params, and tuning validation parity", () => {
  it("accepts valid Strata auto-tuned launch_config identically across Edge and Zod", () => {
    const out = expectBothAccept({
      ...basePayload,
      engine: "strata",
      launch_config: {
        command: [
          "python",
          "serve/server.py",
          "--engine",
          "strata",
          "--config",
          "<config>",
          "--kv-resident",
          "65536",
        ],
        startup_args: ["--kv-resident", "65536", "--kv-grow", "--max-context", "32768"],
        context_size: 32768,
        formal: true,
        env: {
          STRATA_PIN_BY_NEED: " 1 ",
          CUDA_VISIBLE_DEVICES: "0",
        },
        request_params: {
          spec_min_p: 0.5,
          draft_steps: 4,
          fast_path: true,
          profile: " balanced ",
          zero_val: -0,
        },
        tuning: {
          source: "strata_auto",
          answer_class: "placement",
          mode: "thorough",
          gain_pct: 12.4,
          base_tps: 40.5,
          tuned_tps: 45.5,
          changed_args: ["--kv-resident", "--kv-grow"],
          changed_env: ["STRATA_PIN_BY_NEED"],
          changed_request_params: ["spec_min_p"],
        },
      },
    });
    expect(out.launch_config).toEqual({
      command: [
        "python",
        "serve/server.py",
        "--engine",
        "strata",
        "--config",
        "<config>",
        "--kv-resident",
        "65536",
      ],
      startup_args: ["--kv-resident", "65536", "--kv-grow", "--max-context", "32768"],
      context_size: 32768,
      formal: true,
      env: {
        STRATA_PIN_BY_NEED: "1",
        CUDA_VISIBLE_DEVICES: "0",
      },
      request_params: {
        spec_min_p: 0.5,
        draft_steps: 4,
        fast_path: true,
        profile: "balanced",
        zero_val: 0,
      },
      tuning: {
        source: "strata_auto",
        answer_class: "placement",
        mode: "thorough",
        gain_pct: 12.4,
        base_tps: 40.5,
        tuned_tps: 45.5,
        changed_args: ["--kv-resident", "--kv-grow"],
        changed_env: ["STRATA_PIN_BY_NEED"],
        changed_request_params: ["spec_min_p"],
      },
    });

    // Empty env / request_params objects normalize away; empty launch_config normalizes to null.
    expect(
      expectBothAccept({
        ...basePayload,
        launch_config: { env: {}, request_params: {} },
      }).launch_config,
    ).toBeNull();

    // All tuning enum combinations & gain_pct bounds.
    for (const source of [
      "strata_auto",
      "splash_auto",
      "llama_cpp_auto",
      "mlx_lm_auto",
      "vllm_auto",
      "inferyard_sweep",
      "manual",
    ] as const) {
      for (const answerClass of ["exact", "placement", "nonrepeatable", "quality"] as const) {
        expectBothAccept({
          ...basePayload,
          launch_config: {
            tuning: { source, answer_class: answerClass, mode: "quick", gain_pct: -100 },
          },
        });
      }
      expectBothAccept({
        ...basePayload,
        launch_config: {
          tuning: { source, answer_class: null, mode: null, gain_pct: 10000 },
        },
      });
    }
  });

  it("accepts realistic Splash launch_config payloads identically across Edge and Zod", () => {
    const splashLaunchConfig = {
      command: [
        "splash", "serve", "--model", "unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M",
        "--model-dir", "<model>", "--max-context", "32768", "--kv-format", "nvfp4",
      ],
      startup_args: [
        "--kv-format", "nvfp4", "--state-format", "bf16", "--weights", "auto",
        "--activations", "bf16", "--verify-rows", "all", "--max-concurrent-requests", "4",
        "--max-memory", "28G", "--disable-ane", "--language-only", "--no-webui",
      ],
      context_size: 32768,
      formal: true,
      env: { SPLASH_LOG_LEVEL: "info" },
      request_params: { temperature: 0.2, top_p: 0.9 },
    };
    const out = expectBothAccept({
      ...basePayload,
      artifact_id: "qwen4-35b-a3b-ud-q4-k-m",
      engine: "splash",
      backend: "metal",
      hardware_label: "Apple M4 Max 64GB",
      hardware_class: "apple-m4-max-64gb",
      launch_config: splashLaunchConfig,
    });
    expect(out.engine).toBe("splash");
    expect(out.backend).toBe("metal");
    expect(out.launch_config).toEqual(splashLaunchConfig);

    const fallbackCfg = {
      startup_args: ["--kv-format", "int8", "--weights", "auto", "--disable-ane"],
      context_size: 16384,
    };
    expect(
      expectBothAccept({ ...basePayload, engine: "splash", backend: "metal", launch_config: fallbackCfg })
        .launch_config,
    ).toEqual(fallbackCfg);

    const splashAutoCfg = {
      startup_args: ["--kv-format", "bf16", "--activations", "auto", "--ple-memory", "off"],
      context_size: 32768,
      formal: true,
      tuning: {
        source: "splash_auto" as const,
        answer_class: "exact" as const,
        mode: "quick" as const,
        gain_pct: 14.2,
      },
    };
    expect(
      expectBothAccept({
        ...basePayload,
        engine: "splash",
        backend: "metal",
        launch_config: splashAutoCfg,
      }).launch_config,
    ).toEqual(splashAutoCfg);

    expectBothReject(
      {
        ...basePayload,
        engine: "splash",
        backend: "metal",
        launch_config: { tuning: { source: "splash_unknown", answer_class: "exact" } },
      },
      "invalid_launch_config",
    );

    expectBothReject(
      {
        ...basePayload,
        engine: "splash",
        backend: "metal",
        launch_config: { startup_args: ["--kv-format", "nvfp4", "--hf-token", "hf_secret_123"] },
      },
      "launch_config_credentials_forbidden",
    );
  });

  it("accepts realistic llama_cpp_auto, mlx_lm_auto, and vllm_auto launch_config payloads identically across Edge and Zod", () => {
    const llamaCppAutoCfg = {
      command: [
        "llama-server",
        "-m",
        "<model>",
        "--ctx-size",
        "16384",
        "--n-gpu-layers",
        "99",
        "--threads",
        "8",
        "-fa",
        "on",
      ],
      startup_args: ["-fa", "on", "--batch-size", "2048", "--ubatch-size", "512"],
      context_size: 16384,
      gpu_layers: 99,
      threads: 8,
      formal: true,
      env: { GGML_METAL_FUSION: "1" },
      request_params: { temperature: 0.2 },
      tuning: {
        source: "llama_cpp_auto" as const,
        answer_class: "exact" as const,
        mode: "quick" as const,
        gain_pct: 18.5,
      },
    };
    expect(
      expectBothAccept({
        ...basePayload,
        artifact_id: "qwen3-8b-q4-k-m",
        engine: "llama-cpp",
        backend: "metal",
        launch_config: llamaCppAutoCfg,
      }).launch_config,
    ).toEqual(llamaCppAutoCfg);

    const mlxLmAutoCfg = {
      startup_args: ["--prompt-cache-size", "4", "--kv-bits", "8", "--kv-group-size", "64"],
      context_size: 32768,
      formal: true,
      env: { MLX_METAL_FAST_SYNCH: "1" },
      tuning: {
        source: "mlx_lm_auto" as const,
        answer_class: "quality" as const,
        mode: "thorough" as const,
        gain_pct: 11.3,
      },
    };
    expect(
      expectBothAccept({
        ...basePayload,
        artifact_id: "qwen3-14b-mlx-4bit",
        engine: "mlx-lm",
        backend: "metal",
        launch_config: mlxLmAutoCfg,
      }).launch_config,
    ).toEqual(mlxLmAutoCfg);

    const vllmAutoCfg = {
      startup_args: [
        "--gpu-memory-utilization",
        "0.92",
        "--kv-cache-dtype",
        "fp8",
        "--enable-prefix-caching",
      ],
      context_size: 32768,
      formal: true,
      env: { VLLM_USE_V1: "1" },
      request_params: { top_p: 0.95 },
      tuning: {
        source: "vllm_auto" as const,
        answer_class: "placement" as const,
        mode: "thorough" as const,
        gain_pct: 24.7,
      },
    };
    expect(
      expectBothAccept({
        ...basePayload,
        artifact_id: "qwen3-32b-awq",
        engine: "vllm",
        backend: "cuda",
        hardware_label: "NVIDIA RTX 4090 24GB",
        hardware_class: "nvidia-rtx-4090-24gb",
        launch_config: vllmAutoCfg,
      }).launch_config,
    ).toEqual(vllmAutoCfg);

    for (const badSource of ["llama_cpp_unknown", "mlx_lm_unknown", "vllm_unknown"]) {
      expectBothReject(
        {
          ...basePayload,
          launch_config: { tuning: { source: badSource, answer_class: "exact" } },
        },
        "invalid_launch_config",
      );
    }
  });

  it("rejects secret env and request_params keys and credential values with launch_config_credentials_forbidden", () => {
    const secretEnvKeys = [
      "OPENAI_API_KEY",
      "HF_TOKEN",
      "MY_SECRET",
      "DB_PASSWORD",
      "USER_PASSWD",
      "OAUTH_HEADER",
      "AWS_CREDENTIAL",
      "SESSION_COOKIE",
      "PRIVATE_ENDPOINT",
      "BEARER_VAL",
    ];
    for (const key of secretEnvKeys) {
      expectBothReject(
        { ...basePayload, launch_config: { env: { [key]: "1" } } },
        "launch_config_credentials_forbidden",
      );
    }

    const secretReqKeys = [
      "api_key",
      "auth_token",
      "client_secret",
      "db_password",
      "user_passwd",
      "oauth_mode",
      "credential_id",
      "session_cookie",
      "private_flag",
      "bearer_val",
    ];
    for (const key of secretReqKeys) {
      expectBothReject(
        { ...basePayload, launch_config: { request_params: { [key]: "ok" } } },
        "launch_config_credentials_forbidden",
      );
    }

    expectBothReject(
      { ...basePayload, launch_config: { env: { STRATA_OPT: "sk-proj-secret123" } } },
      "launch_config_credentials_forbidden",
    );
    expectBothReject(
      { ...basePayload, launch_config: { env: { STRATA_URL: "https://user:pass@example.com" } } },
      "launch_config_credentials_forbidden",
    );
    expectBothReject(
      { ...basePayload, launch_config: { request_params: { custom_val: "sk-leak-999" } } },
      "launch_config_credentials_forbidden",
    );
  });

  it("rejects malformed env, request_params, tuning, and forbidden startup flags identically across Edge and Zod", () => {
    const nineEnv = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`VAR_${i}`, "1"]));
    const nineReq = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`param_${i}`, i]));

    const invalidConfigs: unknown[] = [
      "not-an-object",
      [],
      { startup_args: ["--port", "8080"] },
      { env: [] },
      { env: nineEnv },
      { env: { lower_var: "1" } },
      { env: { A: "1" } },
      { env: { [`A${"B".repeat(64)}`]: "1" } },
      { env: { STRATA_OPT: "" } },
      { env: { STRATA_OPT: "   " } },
      { env: { STRATA_OPT: "a".repeat(129) } },
      { env: { STRATA_OPT: "1\n2" } },
      { env: { STRATA_OPT: 1 } },
      { request_params: [] },
      { request_params: nineReq },
      { request_params: { UPPER_PARAM: 1 } },
      { request_params: { [`p${"a".repeat(32)}`]: 1 } },
      { request_params: { spec_min_p: "" } },
      { request_params: { spec_min_p: "a".repeat(65) } },
      { request_params: { spec_min_p: "ok\t" } },
      { request_params: { spec_min_p: Number.NaN } },
      { request_params: { spec_min_p: Number.POSITIVE_INFINITY } },
      { request_params: { spec_min_p: null } },
      { request_params: { spec_min_p: { nested: true } } },
      { tuning: "strata_auto" },
      { tuning: "splash_auto" },
      { tuning: "llama_cpp_auto" },
      { tuning: "mlx_lm_auto" },
      { tuning: "vllm_auto" },
      { tuning: {} },
      { tuning: { source: "unknown_tuner" } },
      { tuning: { source: "strata_auto", answer_class: "approx" } },
      { tuning: { source: "splash_auto", answer_class: "approx" } },
      { tuning: { source: "llama_cpp_auto", answer_class: "approx" } },
      { tuning: { source: "mlx_lm_auto", answer_class: "approx" } },
      { tuning: { source: "vllm_auto", answer_class: "approx" } },
      { tuning: { source: "strata_auto", mode: "ultra" } },
      { tuning: { source: "splash_auto", mode: "ultra" } },
      { tuning: { source: "llama_cpp_auto", mode: "ultra" } },
      { tuning: { source: "mlx_lm_auto", mode: "ultra" } },
      { tuning: { source: "vllm_auto", mode: "ultra" } },
      { tuning: { source: "strata_auto", gain_pct: -100.1 } },
      { tuning: { source: "splash_auto", gain_pct: 10000.1 } },
      { tuning: { source: "llama_cpp_auto", gain_pct: -100.1 } },
      { tuning: { source: "mlx_lm_auto", gain_pct: 10000.1 } },
      { tuning: { source: "vllm_auto", gain_pct: -100.1 } },
      { tuning: { source: "strata_auto", gain_pct: 10000.1 } },
      { tuning: { source: "strata_auto", gain_pct: Number.NaN } },
      { tuning: { source: "strata_auto", gain_pct: "8.4" } },
      { tuning: { source: "strata_auto", base_tps: 0 } },
      { tuning: { source: "strata_auto", base_tps: 100001 } },
      { tuning: { source: "strata_auto", tuned_tps: -1 } },
      { tuning: { source: "strata_auto", changed_args: ["--port"] } },
      { tuning: { source: "strata_auto", changed_args: ["kv-grow"] } },
      { tuning: { source: "strata_auto", changed_env: ["bad_env"] } },
      { tuning: { source: "strata_auto", changed_request_params: ["BAD_REQ"] } },
    ];

    for (const launch_config of invalidConfigs) {
      expectBothReject({ ...basePayload, launch_config }, "invalid_launch_config");
    }
  });
});
