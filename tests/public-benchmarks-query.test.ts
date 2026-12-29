import { describe, expect, it } from "vitest";

import { communitySubmissionInputSchema } from "@/modules/community/contracts";

import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";
import { handlePublicBenchmarksRequest } from "../supabase/functions/public-benchmarks/handler";
import { parsePublicBenchmarksQuery } from "../supabase/functions/public-benchmarks/query";

const VALID_SUBMISSION_BASE = {
  schema_version: "community-submission.v1" as const,
  source_manifest_sha256: "a".repeat(64),
  artifact_id: "qwen3-32b-q4",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "on" as const,
  speed_metric: "decode_tps" as const,
  speed_tps: 42.5,
  passed: 112,
  total: 120,
  pass_rate: 112 / 120,
  peak_mem_bytes: 20_000_000_000,
  hardware_label: "Apple M5 Pro 64GB",
  hardware_class: "apple-m5-pro-64gb",
};

describe("public-benchmarks server-side query filters and hardware_spec parity", () => {
  it("parses optional query filters safely and blocks zh-svg-pelican override", () => {
    const parsed = parsePublicBenchmarksQuery(
      "https://example.test/functions/v1/public-benchmarks?suite=zh-vision&hardware=apple-m5-pro-64gb&scope=aggregates&limit=150",
      5000,
    );
    expect(parsed).toEqual({
      suite: "zh-vision",
      hardwareClass: "apple-m5-pro-64gb",
      artifactId: null,
      scope: "aggregates",
      excludeSmoke: false,
      rowCapOverride: 150,
    });

    const blocked = parsePublicBenchmarksQuery(
      "https://example.test/functions/v1/public-benchmarks?suite=zh-svg-pelican&exclude_smoke=1",
      5000,
    );
    expect(blocked.suite).toBeNull();
    expect(blocked.excludeSmoke).toBe(true);
  });

  it("forwards suite, hardware, and scope=aggregates filters to PostgREST without querying submissions", async () => {
    const requestedUrls: URL[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      requestedUrls.push(url);
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-range": "0-0/0" },
      });
    };

    const res = await handlePublicBenchmarksRequest(
      new Request(
        "https://supabase.example.test/functions/v1/public-benchmarks?suite=zh-vision&hardware=rtx-4090-24gb&scope=aggregates&limit=50",
      ),
      {
        supabaseUrl: "https://supabase.example.test",
        supabaseAnonKey: "sb_publishable_test",
        fetchImpl,
      },
    );

    expect(res.status).toBe(200);
    expect(requestedUrls).toHaveLength(1);
    expect(requestedUrls[0]?.pathname).toContain("public_community_aggregates");
    expect(requestedUrls[0]?.searchParams.get("suite")).toBe("eq.zh-vision");
    expect(requestedUrls[0]?.searchParams.get("hardware_class")).toBe("eq.rtx-4090-24gb");
    expect(requestedUrls[0]?.searchParams.get("limit")).toBe("50");
  });

  it("accepts valid hardware_spec and rejects invalid hardware_spec consistently across Zod and Edge", () => {
    const valid = {
      ...VALID_SUBMISSION_BASE,
      hardware_spec: {
        vendor: "apple" as const,
        accelerator: "unified" as const,
        chip_family: "Apple M5 Pro",
        ram_gb: 64,
        vram_gb: null,
      },
    };
    const zodOk = communitySubmissionInputSchema.safeParse(valid);
    expect(zodOk.success).toBe(true);
    const edgeOk = parseCommunitySubmission(valid);
    expect(edgeOk.hardware_spec).toMatchObject({
      vendor: "apple",
      accelerator: "unified",
      ram_gb: 64,
    });

    const invalid = {
      ...VALID_SUBMISSION_BASE,
      hardware_spec: { vendor: "unknown-vendor", accelerator: "gpu" },
    };
    expect(communitySubmissionInputSchema.safeParse(invalid).success).toBe(false);
    expect(() => parseCommunitySubmission(invalid)).toThrow("invalid_hardware_spec");
  });
});
