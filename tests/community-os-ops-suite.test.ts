import { describe, expect, it } from "vitest";

import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

describe("zh-os-ops community submission validation parity", () => {
  const basePayload = {
    schema_version: "community-submission.v1" as const,
    source_manifest_sha256: "a".repeat(64),
    artifact_id: "model-qwen3-8b-q4",
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-os-ops",
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off" as const,
    speed_metric: "decode_tps" as const,
    speed_tps: 62.5,
    passed: 27,
    total: 30,
    pass_rate: 0.9,
    peak_mem_bytes: 6_200_000_000,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
  };

  it("accepts zh-os-ops v1 submissions identically in Zod and Edge validators", () => {
    expect(parseCommunitySubmission(basePayload)).toEqual(
      communitySubmissionInputSchema.parse(basePayload),
    );
  });

  it("rejects mismatched major version and svg_outputs for zh-os-ops in both validators", () => {
    const invalidPayloads = [
      { ...basePayload, bundle_version: "2.0.0" },
      { ...basePayload, svg_outputs: [{ case_id: "c1", svg: "<svg></svg>" }] },
    ];
    for (const sample of invalidPayloads) {
      expect(communitySubmissionInputSchema.safeParse(sample).success).toBe(false);
      expect(() => parseCommunitySubmission(sample)).toThrow();
    }
  });
});
