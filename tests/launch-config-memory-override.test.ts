import { describe, expect, it, vi } from "vitest";

vi.mock("jsr:@supabase/supabase-js@2", () => ({
  createClient: vi.fn(),
}));

import {
  aggregateToRow,
  buildHardwareIndex,
  officialToRow,
  submissionToRow,
} from "@/modules/community/benchmark-rows";
import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import {
  buildInferYardDeepLink,
  formatLaunchCommand,
  parseLaunchConfig,
  parseStrictLaunchConfig,
} from "@/modules/community/launch-config";
import { parseOfficialCatalogBundle } from "@/modules/community/official-catalog-parser";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";
import { aggregate, official, submission } from "./benchmark-test-fixtures";
import { parseBothAccept } from "./helpers/submission-parity";

const handlersPath = "../supabase/functions/admin-api/handlers.ts";
const { dispatchAdminAction } = (await import(handlersPath)) as {
  dispatchAdminAction: (
    db: unknown,
    admin: { userId: string; githubId: string; githubLogin: string; displayName: string; avatarUrl: string },
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<{ status: number; body: Record<string, unknown> }>;
};

const BASE_SUBMISSION = {
  schema_version: "community-submission.v1" as const,
  source_manifest_sha256: "a".repeat(64),
  artifact_id: "qwen3-32b-q4",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off" as const,
  speed_metric: "decode_tps" as const,
  speed_tps: 42.5,
  passed: 54,
  total: 60,
  pass_rate: 0.9,
  peak_mem_bytes: 20_000_000_000,
  hardware_label: "Apple M4 Pro 24GB",
  hardware_class: "apple-m4-pro-24gb",
};

describe("launch_config.memory_override contract & parity", () => {
  it("preserves memory_override: true, omits false/null/undefined, and rejects non-boolean values identically across Edge, Zod, and helper", () => {
    const onlyOverride = parseBothAccept({
      ...BASE_SUBMISSION,
      launch_config: { memory_override: true },
    });
    expect(onlyOverride.launch_config).toEqual({ memory_override: true });
    expect(parseLaunchConfig({ memory_override: true })).toEqual({ memory_override: true });
    expect(parseStrictLaunchConfig({ memory_override: true })).toEqual({ memory_override: true });

    const combined = parseBothAccept({
      ...BASE_SUBMISSION,
      launch_config: { context_size: 8192, memory_override: true, formal: true },
    });
    expect(combined.launch_config).toEqual({
      context_size: 8192,
      formal: true,
      memory_override: true,
    });

    const onlyFalse = parseBothAccept({
      ...BASE_SUBMISSION,
      launch_config: { memory_override: false },
    });
    expect(onlyFalse.launch_config).toBeNull();
    expect(parseLaunchConfig({ memory_override: false })).toBeNull();
    expect(parseStrictLaunchConfig({ memory_override: false })).toBeNull();

    const withFalse = parseBothAccept({
      ...BASE_SUBMISSION,
      launch_config: { context_size: 8192, memory_override: false },
    });
    expect(withFalse.launch_config).toEqual({ context_size: 8192 });
    expect("memory_override" in (withFalse.launch_config ?? {})).toBe(false);
    expect(parseLaunchConfig({ context_size: 8192, memory_override: false })).toEqual({
      context_size: 8192,
    });

    for (const bad of ["true", "false", 1, 0, {}, []]) {
      const payload = { ...BASE_SUBMISSION, launch_config: { memory_override: bad } };
      expect(communitySubmissionInputSchema.safeParse(payload).success).toBe(false);
      expect(() => parseCommunitySubmission(payload)).toThrow("invalid_launch_config");
      expect(() => parseStrictLaunchConfig({ memory_override: bad })).toThrow("invalid_launch_config");
      expect(parseLaunchConfig({ memory_override: bad })).toBeNull();
    }
  });

  it("passes memory_override through catalog parser and adapters without affecting launch commands or deep links", () => {
    const parsedCatalog = parseOfficialCatalogBundle({
      catalog: {
        models: [
          {
            title: "Qwen3 32B",
            publisher: "Qwen",
            artifacts: [{ id: "qwen3-32b", quantization: "Q4_K_M", publisher: "Qwen", sources: [] }],
          },
        ],
      },
      evidence: {
        "qwen3-32b": [
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-core",
            speed_tps: 38.0,
            pass_rate: 0.92,
            hardware_label: "Apple M4 Pro 24GB",
            launch_config: { context_size: 8192, memory_override: true },
          },
        ],
      },
    });
    expect(parsedCatalog[0]?.launch_config).toEqual({ context_size: 8192, memory_override: true });

    const off = official({ launch_config: { context_size: 8192, memory_override: true } });
    const sub = submission({ launch_config: { context_size: 8192, memory_override: true } });
    const agg = aggregate({ recommended_launch_config: { context_size: 8192, memory_override: true } });
    const hw = buildHardwareIndex([off], [sub], [agg]);

    expect(officialToRow(off, hw).launchConfig?.memory_override).toBe(true);
    expect(submissionToRow(sub, undefined, hw).launchConfig?.memory_override).toBe(true);
    expect(aggregateToRow(agg, undefined, hw).launchConfig?.memory_override).toBe(true);

    expect(
      formatLaunchCommand({ context_size: 8192, memory_override: true }, { engine: "llama-cpp" }),
    ).toBe(formatLaunchCommand({ context_size: 8192 }, { engine: "llama-cpp" }));
    expect(formatLaunchCommand({ memory_override: true })).toBeNull();

    const linkWithOverride = buildInferYardDeepLink({
      artifactId: "qwen3-32b",
      engine: "llama-cpp",
      launchConfig: { context_size: 8192, memory_override: true },
    });
    const linkWithout = buildInferYardDeepLink({
      artifactId: "qwen3-32b",
      engine: "llama-cpp",
      launchConfig: { context_size: 8192 },
    });
    expect(new URL(linkWithOverride!).searchParams.get("memory_override")).toBe("1");
    expect(new URL(linkWithout!).searchParams.get("memory_override")).toBeNull();

    expect(
      formatLaunchCommand({ context_size: 16384 }, { engine: "mlx-lm" }),
    ).toBe("python -m mlx_lm.server --model <model> --max-model-len 16384");
    expect(
      formatLaunchCommand({ context_size: 32768 }, { engine: "strata" }),
    ).toBe("python serve/server.py --engine strata --config <config> --max-context 32768");
    expect(
      formatLaunchCommand({ context_size: 32768 }, { engine: "polystrata" }),
    ).toBe("python serve/server.py --engine strata --config <config> --max-context 32768");

    expect(
      parseLaunchConfig({
        startup_args: ["--max-context", "8192", "--max-ctx", "4096", "--num-speculative-tokens", "4", "--max-tokens-per-request", "2048"],
      }),
    ).toEqual({
      startup_args: ["--num-speculative-tokens", "4", "--max-tokens-per-request", "2048"],
    });
    expect(() => parseStrictLaunchConfig({ startup_args: ["--max-context", "8192"] })).toThrow(
      "invalid_launch_config",
    );
    expect(() => parseStrictLaunchConfig({ startup_args: ["--max-ctx=4096"] })).toThrow(
      "invalid_launch_config",
    );
    expect(
      parseStrictLaunchConfig({
        startup_args: ["--num-speculative-tokens", "4", "--max-tokens-per-request", "2048"],
        tuning: {
          source: "llama_cpp_auto",
          changed_args: ["--num-speculative-tokens", "--max-tokens-per-request", "--max-tokens"],
        },
      }),
    ).toEqual({
      startup_args: ["--num-speculative-tokens", "4", "--max-tokens-per-request", "2048"],
      tuning: {
        source: "llama_cpp_auto",
        changed_args: ["--num-speculative-tokens", "--max-tokens-per-request", "--max-tokens"],
      },
    });
    for (const ext of ["chat.jinja", "chat.jinja2", "prompt.j2", "weights.ninfer"]) {
      expect(() => parseStrictLaunchConfig({ startup_args: ["--template", ext] })).toThrow(
        "invalid_launch_config",
      );
      expect(parseLaunchConfig({ startup_args: ["--template", ext] })).toEqual({
        startup_args: ["--template"],
      });
    }
  });

  it("enriches admin benchmarks.list rows with launch_config from benchmark_submissions", async () => {
    (globalThis as unknown as { Deno?: { env: { get: (k: string) => string | undefined } } }).Deno = {
      env: { get: () => undefined },
    };
    const db = {
      async rpc(name: string) {
        if (name === "admin_benchmark_counts") {
          return { data: { pending: 1, approved: 0, rejected: 0, withdrawn: 0 }, error: null };
        }
        return {
          data: {
            items: [{ id: 77, artifact_id: "qwen3-32b" }],
            total: 1,
            page: 1,
          },
          error: null,
        };
      },
      from(table: string) {
        expect(table).toBe("benchmark_submissions");
        return {
          select: () => ({
            in: async (_col: string, ids: number[]) => {
              expect(ids).toEqual([77]);
              return {
                data: [{ id: 77, launch_config: { memory_override: true } }],
                error: null,
              };
            },
          }),
        };
      },
    };
    const res = await dispatchAdminAction(
      db,
      { userId: "u1", githubId: "1", githubLogin: "admin", displayName: "Admin", avatarUrl: "" },
      "benchmarks.list",
      { status: "pending" },
    );
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([
      { id: 77, artifact_id: "qwen3-32b", launch_config: { memory_override: true } },
    ]);
  });
});
