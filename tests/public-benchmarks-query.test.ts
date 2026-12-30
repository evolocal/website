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
      "https://example.test/functions/v1/public-benchmarks?suite=zh-vision&hardware=apple-m5-pro-64gb&engine=mlx&scope=aggregates&limit=150&offset=25",
      5000,
    );
    expect(parsed).toEqual({
      suite: "zh-vision",
      hardwareClass: "apple-m5-pro-64gb",
      artifactId: null,
      engine: "mlx",
      before: null,
      q: null,
      page: null,
      pageSize: null,
      scope: "aggregates",
      excludeSmoke: false,
      rowCapOverride: 150,
      offset: 25,
    });

    const blocked = parsePublicBenchmarksQuery(
      "https://example.test/functions/v1/public-benchmarks?suite=zh-svg-pelican&exclude_smoke=1",
      5000,
    );
    expect(blocked.suite).toBeNull();
    expect(blocked.excludeSmoke).toBe(true);
    expect(blocked.engine).toBeNull();
    expect(blocked.offset).toBe(0);
  });

  it("forwards suite, hardware, engine, offset, and scope=aggregates filters to PostgREST without querying submissions", async () => {
    const requestedUrls: URL[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      requestedUrls.push(url);
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const limit = Number(url.searchParams.get("limit") ?? "10");
      const allRows = [
        { artifact_id: "m1", engine: "mlx", suite: "zh-vision", hardware_class: "rtx-4090-24gb" },
        { artifact_id: "m2", engine: "mlx", suite: "zh-vision", hardware_class: "rtx-4090-24gb" },
        { artifact_id: "m3", engine: "mlx", suite: "zh-vision", hardware_class: "rtx-4090-24gb" },
      ];
      const slice = allRows.slice(offset, offset + limit);
      if (offset >= allRows.length && offset > 0) {
        return new Response(
          JSON.stringify({ code: "PGRST103", message: "Requested range not satisfiable" }),
          {
            status: 416,
            headers: { "content-range": `*/${allRows.length}` },
          },
        );
      }
      return new Response(JSON.stringify(slice), {
        status: 200,
        headers: {
          "content-range": `${offset}-${offset + slice.length - 1}/${allRows.length}`,
        },
      });
    };

    const res = await handlePublicBenchmarksRequest(
      new Request(
        "https://supabase.example.test/functions/v1/public-benchmarks?suite=zh-vision&hardware=rtx-4090-24gb&engine=mlx&scope=aggregates&offset=1&limit=1",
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
    expect(requestedUrls[0]?.searchParams.get("engine")).toBe("eq.mlx");
    expect(requestedUrls[0]?.searchParams.get("offset")).toBe("1");
    expect(requestedUrls[0]?.searchParams.get("limit")).toBe("1");
    const body = (await res.json()) as { aggregates: Array<{ artifact_id: string }>; aggregateTotal: number };
    expect(body.aggregates.map((r) => r.artifact_id)).toEqual(["m2"]);
    expect(body.aggregateTotal).toBe(3);

    const pastEnd = await handlePublicBenchmarksRequest(
      new Request(
        "https://supabase.example.test/functions/v1/public-benchmarks?engine=mlx&scope=aggregates&offset=10&limit=5",
      ),
      {
        supabaseUrl: "https://supabase.example.test",
        supabaseAnonKey: "sb_publishable_test",
        fetchImpl,
      },
    );
    expect(pastEnd.status).toBe(200);
    const pastBody = (await pastEnd.json()) as { aggregates: unknown[]; aggregateTotal: number };
    expect(pastBody.aggregates).toEqual([]);
    expect(pastBody.aggregateTotal).toBe(3);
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

    const normalizedInput = {
      ...VALID_SUBMISSION_BASE,
      hardware_spec: {
        vendor: "nvidia" as const,
        accelerator: "gpu" as const,
        chip_family: "   ",
        ram_gb: 24.16,
        vram_gb: 15.94,
      },
    };
    const zodNorm = communitySubmissionInputSchema.safeParse(normalizedInput);
    expect(zodNorm.success).toBe(true);
    const edgeNorm = parseCommunitySubmission(normalizedInput);
    const expectedNorm = {
      vendor: "nvidia",
      accelerator: "gpu",
      chip_family: null,
      ram_gb: 24.2,
      vram_gb: 15.9,
    };
    expect(edgeNorm.hardware_spec).toEqual(expectedNorm);
    if (zodNorm.success) {
      expect(zodNorm.data.hardware_spec).toEqual(expectedNorm);
    }

    const omittedZod = communitySubmissionInputSchema.safeParse(VALID_SUBMISSION_BASE);
    expect(omittedZod.success).toBe(true);
    if (omittedZod.success) {
      expect(omittedZod.data.hardware_spec).toBeUndefined();
    }
    expect(parseCommunitySubmission(VALID_SUBMISSION_BASE).hardware_spec).toBeUndefined();

    const invalid = {
      ...VALID_SUBMISSION_BASE,
      hardware_spec: { vendor: "unknown-vendor", accelerator: "gpu" },
    };
    expect(communitySubmissionInputSchema.safeParse(invalid).success).toBe(false);
    expect(() => parseCommunitySubmission(invalid)).toThrow("invalid_hardware_spec");
  });
});
