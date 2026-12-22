import { describe, expect, it } from "vitest";

import {
  buildInferYardDeepLink,
  formatLaunchCommand,
  parseLaunchConfig,
} from "@/modules/community/launch-config";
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

  it("builds inferyard://launch deeplink with parameters", () => {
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
  });

  it("accepts valid launch_config in edge submit validator and rejects credentials", () => {
    const ok = parseCommunitySubmission(
      baseSubmission({
        launch_config: {
          command: ["llama-server", "-m", "<model>", "-fa", "on"],
          startup_args: ["-fa", "on"],
          context_size: 8192,
          gpu_layers: 99,
        },
      }),
    );
    expect(ok.launch_config).toEqual({
      command: ["llama-server", "-m", "<model>", "-fa", "on"],
      startup_args: ["-fa", "on"],
      context_size: 8192,
      gpu_layers: 99,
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
  });
});
