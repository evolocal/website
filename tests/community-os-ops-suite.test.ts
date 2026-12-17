import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarksSummaryBar } from "@/components/site/benchmarks-summary";
import { OsInlineBreakdown, OsMobileGrid } from "@/components/site/os-ops-scores";
import {
  aggregateToRow,
  buildHardwareIndex,
  officialToRow,
  summarize,
} from "@/modules/community/benchmark-rows";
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
    passed: 23,
    total: 30,
    pass_rate: 23 / 30,
    peak_mem_bytes: 6_200_000_000,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
  };

  const fullOsScores = {
    os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
    os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
    os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
  };

  it("accepts zh-os-ops v1 submissions with or without category_scores identically in Zod and Edge", () => {
    const omittedEdge = parseCommunitySubmission(basePayload);
    const omittedZod = communitySubmissionInputSchema.parse(basePayload);
    expect(omittedEdge).toEqual(omittedZod);
    expect(omittedEdge.category_scores).toBeNull();

    for (const emptyVariant of [undefined, null, {}]) {
      const sample = { ...basePayload, category_scores: emptyVariant };
      const edgeOut = parseCommunitySubmission(sample);
      const zodOut = communitySubmissionInputSchema.parse(sample);
      expect(edgeOut).toEqual(zodOut);
      expect(edgeOut.category_scores).toBeNull();
    }

    const withScores = { ...basePayload, category_scores: fullOsScores };
    expect(parseCommunitySubmission(withScores)).toEqual(
      communitySubmissionInputSchema.parse(withScores),
    );
    expect(parseCommunitySubmission(withScores).category_scores).toEqual(fullOsScores);

    const genericSuiteWithScores = {
      ...basePayload,
      suite: "zh-core",
      bundle_version: "3.1.0",
      category_scores: { reasoning_cn: { passed: 10, total: 12, pass_rate: 10 / 12 } },
    };
    expect(parseCommunitySubmission(genericSuiteWithScores)).toEqual(
      communitySubmissionInputSchema.parse(genericSuiteWithScores),
    );
  });

  it("rejects mismatched major version, svg_outputs, and malformed category_scores in both validators", () => {
    const tooManyKeys = Object.fromEntries(
      Array.from({ length: 17 }, (_, i) => [`cat_${i}`, { passed: 1, total: 1, pass_rate: 1 }]),
    );
    const protoScores = JSON.parse('{"__proto__":{"passed":1,"total":1,"pass_rate":1}}');

    const invalidPayloads: Record<string, unknown>[] = [
      { ...basePayload, bundle_version: "2.0.0" },
      { ...basePayload, svg_outputs: [{ case_id: "c1", svg: "<svg></svg>" }] },
      { ...basePayload, category_scores: [] },
      { ...basePayload, category_scores: "os_linux" },
      { ...basePayload, category_scores: 42 },
      { ...basePayload, category_scores: tooManyKeys },
      { ...basePayload, category_scores: protoScores },
      { ...basePayload, category_scores: { OsWindows: { passed: 1, total: 1, pass_rate: 1 } } },
      { ...basePayload, category_scores: { "os-linux": { passed: 1, total: 1, pass_rate: 1 } } },
      { ...basePayload, category_scores: { ["a".repeat(33)]: { passed: 1, total: 1, pass_rate: 1 } } },
      { ...basePayload, category_scores: { os_windows: null } },
      { ...basePayload, category_scores: { os_windows: { passed: 11, total: 10, pass_rate: 1 } } },
      { ...basePayload, category_scores: { os_windows: { passed: -1, total: 10, pass_rate: 0 } } },
      { ...basePayload, category_scores: { os_windows: { passed: 1.5, total: 10, pass_rate: 0.15 } } },
      { ...basePayload, category_scores: { os_windows: { passed: 0, total: 0, pass_rate: 0 } } },
      { ...basePayload, category_scores: { os_windows: { passed: 1, total: 100_001, pass_rate: 0 } } },
      { ...basePayload, category_scores: { os_windows: { passed: 1, total: 10, pass_rate: 1.1 } } },
      { ...basePayload, category_scores: { os_windows: { passed: 1, total: 10, pass_rate: -0.1 } } },
      { ...basePayload, category_scores: { os_windows: { passed: 1, total: 10, pass_rate: Number.NaN } } },
    ];

    for (const sample of invalidPayloads) {
      expect(communitySubmissionInputSchema.safeParse(sample).success).toBe(false);
      expect(() => parseCommunitySubmission(sample)).toThrow();
    }
  });
});

describe("zh-os-ops display invariants and summary bar", () => {
  it("renders canonical Windows -> Linux -> macOS order and dash for missing OS values", () => {
    const hw = buildHardwareIndex([], [], []);
    const aggRow = aggregateToRow(
      {
        artifact_id: "qwen3-8b",
        hardware_class: "m4-max",
        engine: "llama-cpp",
        backend: "metal",
        suite: "zh-os-ops",
        bundle_version: "1.0.0",
        scorer_version: "phase2.v3",
        reasoning_mode: "off",
        speed_metric: "decode_tps",
        median_tps: 60,
        p25_tps: 55,
        p75_tps: 65,
        median_pass_rate: 0.7,
        sample_count: 3,
        contributor_count: 2,
        updated_at: "2026-12-17T00:00:00Z",
        median_peak_mem_bytes: null,
        median_peak_gpu_mem_bytes: null,
        median_latency_p50_ms: null,
        median_category_pass_rates: { os_windows: 0.6, os_linux: 0.8 },
      },
      undefined,
      hw,
    );

    const inlineText = load(
      renderToStaticMarkup(createElement(OsInlineBreakdown, { scores: aggRow.categoryScores })),
    ).text();
    expect(inlineText).toMatch(/Win.*60%.*Linux.*80%.*macOS.*—/);
    expect(inlineText).not.toMatch(/macOS\s*0/);

    const grid$ = load(
      renderToStaticMarkup(createElement(OsMobileGrid, { scores: aggRow.categoryScores })),
    );
    expect(grid$("dt").map((_, el) => grid$(el).text()).get()).toEqual([
      "Windows",
      "Linux",
      "macOS",
    ]);
    expect(grid$("dd").eq(2).text()).toBe("—");

    const officialRow = officialToRow(
      {
        id: "o-os",
        artifact_id: "qwen3-8b",
        model_title: "Qwen3 8B",
        quantization: "Q4_K_M",
        model_publisher: "Qwen",
        artifact_publisher: "",
        sources: [],
        hardware_label: "M4 Max",
        engine: "llama-cpp",
        backend: "metal",
        suite: "zh-os-ops",
        bundle_version: "1.0.0",
        scorer_version: "phase2.v3",
        reasoning_mode: "off",
        speed_metric: "decode_tps",
        speed_tps: 60,
        passed: 23,
        total: 30,
        pass_rate: 23 / 30,
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
        decode_tps: 60,
        output_tps: null,
        latency_p50_ms: null,
        latency_p95_ms: null,
        context_size: null,
        measured_at: "2026-12-17T00:00:00Z",
        category_scores: {
          os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
          os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
        },
      },
      hw,
    );

    const summary = summarize([officialRow], []);
    const $en = load(
      renderToStaticMarkup(
        createElement(BenchmarksSummaryBar, { summary, suite: "zh-os-ops", locale: "en" }),
      ),
    );
    expect($en("dt").text()).toContain("Top Windows");
    expect($en("dt").text()).toContain("Top Linux");
    expect($en("dt").text()).toContain("Top macOS");
    expect($en.text()).toContain("60.0%");
    expect($en.text()).toContain("80.0%");

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarksSummaryBar, { summary, suite: "zh-os-ops", locale: "zh" }),
      ),
    );
    expect($zh("dt").text()).toContain("Windows 最高通过率");
    expect($zh("dt").text()).toContain("macOS 最高通过率");
  });
});
