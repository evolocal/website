import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { formatSuiteOptionLabel } from "@/lib/i18n/messages/benchmarks-os-ops";
import { buildHardwareIndex, officialToRow } from "@/modules/community/benchmark-rows";
import {
  communitySubmissionInputSchema,
  SUPPORTED_SUITE_MAJORS,
  VISION_SUITE,
} from "@/modules/community/contracts";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

describe("zh-vision community submission validation parity", () => {
  const basePayload = {
    schema_version: "community-submission.v1" as const,
    source_manifest_sha256: "b".repeat(64),
    artifact_id: "model-qwen3-vl-8b-q4",
    engine: "llama-cpp",
    backend: "metal",
    suite: VISION_SUITE,
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "on" as const,
    speed_metric: "decode_tps" as const,
    speed_tps: 48.2,
    passed: 24,
    total: 30,
    pass_rate: 24 / 30,
    peak_mem_bytes: 7_400_000_000,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
  };

  const fullVisionScores = {
    vision_ocr: { passed: 5, total: 6, pass_rate: 5 / 6 },
    vision_chart: { passed: 5, total: 6, pass_rate: 5 / 6 },
    vision_struct: { passed: 4, total: 6, pass_rate: 4 / 6 },
    vision_spatial: { passed: 5, total: 6, pass_rate: 5 / 6 },
    vision_dev_multi: { passed: 5, total: 6, pass_rate: 5 / 6 },
  };

  it("registers zh-vision major 1 and validates identically in Zod and Edge", () => {
    expect(SUPPORTED_SUITE_MAJORS[VISION_SUITE]).toBe("1");

    const omittedEdge = parseCommunitySubmission(basePayload);
    const omittedZod = communitySubmissionInputSchema.parse(basePayload);
    expect(omittedEdge).toEqual(omittedZod);
    expect(omittedEdge.category_scores).toBeNull();

    const withScores = { ...basePayload, category_scores: fullVisionScores };
    const edgeOut = parseCommunitySubmission(withScores);
    const zodOut = communitySubmissionInputSchema.parse(withScores);
    expect(edgeOut).toEqual(zodOut);
    expect(edgeOut.category_scores).toEqual(fullVisionScores);
  });

  it("rejects mismatched major version for zh-vision in both validators", () => {
    const badMajor = { ...basePayload, bundle_version: "2.0.0" };
    expect(() => parseCommunitySubmission(badMajor)).toThrow();
    expect(() => communitySubmissionInputSchema.parse(badMajor)).toThrow();
  });
});

describe("zh-vision suite option labels and row detail breakdown", () => {
  it("formats zh-vision suite label in en and zh", () => {
    expect(formatSuiteOptionLabel(VISION_SUITE, VISION_SUITE, "en")).toBe("zh-vision · Vision");
    expect(formatSuiteOptionLabel(VISION_SUITE, VISION_SUITE, "zh")).toBe("zh-vision · 视觉多模态");
  });

  it("renders all 5 vision categories in canonical order in en and zh", () => {
    const hw = buildHardwareIndex([], [], []);
    const row = officialToRow(
      {
        id: "o-vision",
        artifact_id: "model-qwen3-vl-8b-q4",
        model_title: "Qwen3-VL-8B",
        quantization: "Q4_K_M",
        model_publisher: "Qwen",
        artifact_publisher: "",
        sources: [],
        hardware_label: "Apple M4 Max 64GB",
        engine: "llama-cpp",
        backend: "metal",
        suite: VISION_SUITE,
        bundle_version: "1.0.0",
        scorer_version: "phase2.v3",
        reasoning_mode: "on",
        speed_metric: "decode_tps",
        speed_tps: 48.2,
        passed: 24,
        total: 30,
        pass_rate: 0.8,
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
        decode_tps: 48.2,
        output_tps: null,
        latency_p50_ms: null,
        latency_p95_ms: null,
        context_size: 8192,
        measured_at: "2026-12-29T00:00:00Z",
        category_scores: {
          vision_dev_multi: { passed: 5, total: 6, pass_rate: 5 / 6 },
          vision_ocr: { passed: 5, total: 6, pass_rate: 5 / 6 },
          vision_spatial: { passed: 4, total: 6, pass_rate: 4 / 6 },
          vision_chart: { passed: 5, total: 6, pass_rate: 5 / 6 },
          vision_struct: { passed: 5, total: 6, pass_rate: 5 / 6 },
        },
      },
      hw,
    );

    const htmlZh = renderToStaticMarkup(
      createElement(BenchmarkRowDetail, { row, kind: "official", locale: "zh" }),
    );
    const $zh = load(htmlZh);
    const textZh = $zh.text();
    const expectedZh = ["文档识图", "图表解析", "结构理解", "空间推理", "开发与多图"];
    for (let i = 0; i < expectedZh.length - 1; i += 1) {
      expect(textZh.indexOf(expectedZh[i]!)).toBeGreaterThan(-1);
      expect(textZh.indexOf(expectedZh[i]!)).toBeLessThan(textZh.indexOf(expectedZh[i + 1]!));
    }

    const htmlEn = renderToStaticMarkup(
      createElement(BenchmarkRowDetail, { row, kind: "official", locale: "en" }),
    );
    const $en = load(htmlEn);
    const textEn = $en.text();
    const expectedEn = [
      "Document OCR",
      "Chart Reading",
      "Structural Understanding",
      "Spatial Reasoning",
      "Dev & Multi-Image",
    ];
    for (let i = 0; i < expectedEn.length - 1; i += 1) {
      expect(textEn.indexOf(expectedEn[i]!)).toBeGreaterThan(-1);
      expect(textEn.indexOf(expectedEn[i]!)).toBeLessThan(textEn.indexOf(expectedEn[i + 1]!));
    }
  });
});
