import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkCard as AdminBenchmarkCard } from "@/components/admin/views/benchmarks-view";
import { BenchmarksSummaryBar } from "@/components/site/benchmarks-summary";
import { GroupHeading } from "@/components/site/benchmarks-table-parts";
import { BenchmarksToolbar } from "@/components/site/benchmarks-toolbar";
import type { AdminBenchmarkRow } from "@/modules/admin/client-types";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import {
  aggregateToRow,
  buildHardwareIndex,
  filterAggregateRows,
  hardwareOptions,
  isUnknownHardware,
  officialToRow,
  submissionToRow,
  summarize,
} from "@/modules/community/benchmark-rows";
import { DEFAULT_VIEW_STATE } from "@/modules/community/benchmark-url-state";

import { aggregate, official, submission } from "./benchmark-test-fixtures";

describe("summarize & hardwareOptions", () => {
  it("reports best results with their hardware and counts aggregate-only hardware", () => {
    const hw = buildHardwareIndex([official({})], [submission({})], [aggregate({ hardware_class: "rtx-3060-12g" })]);
    const officialRows = [officialToRow(official({}), hw)];
    const subRows = [submissionToRow(submission({ speed_tps: 120 }), undefined, hw)];
    const summary = summarize(officialRows, subRows);
    expect(summary.totalRuns).toBe(2);
    expect(summary.bestSpeed).toMatchObject({ tps: 120, hardware: "Apple M4 Max 64GB" });
    const aggRows = [aggregateToRow(aggregate({ hardware_class: "rtx-3060-12g" }), undefined, hw)];
    const options = hardwareOptions([...officialRows, ...subRows], hw, aggRows);
    expect(options).toEqual([
      { key: officialRows[0].hardwareKey, label: "Apple M4 Max 64GB", count: 2 },
      { key: "rtx-3060-12g", label: "RTX 3060 12G", count: 1 },
    ]);
  });

  it("detects unknown hardware variants, excludes them from hardwareCount & aggregates, and sinks them to the bottom of hardwareOptions", () => {
    expect(isUnknownHardware("")).toBe(true);
    expect(isUnknownHardware("   ")).toBe(true);
    expect(isUnknownHardware("unknown")).toBe(true);
    expect(isUnknownHardware("UNKNOWN")).toBe(true);
    expect(isUnknownHardware("unknown-hardware")).toBe(true);
    expect(isUnknownHardware("Unknown Hardware")).toBe(true);
    expect(isUnknownHardware("unknown_hardware")).toBe(true);
    expect(isUnknownHardware("custom-class", "Unknown")).toBe(true);
    expect(isUnknownHardware("custom-class", "Unknown Hardware")).toBe(true);
    expect(isUnknownHardware("apple-m4-max-64gb")).toBe(false);
    expect(isUnknownHardware("apple-m4-max-64gb", null)).toBe(false);
    expect(isUnknownHardware("apple-m4-max-64gb", "")).toBe(false);
    expect(isUnknownHardware("nvidia-rtx-4090-24gb", "NVIDIA RTX 4090 24GB")).toBe(false);

    const zotacOfficial = official({
      id: "o-zotac",
      hardware_label: "Zotac RTX 5090 32GB",
      speed_tps: 90,
      pass_rate: 0.85,
    });
    const validSub = submission({
      id: 98,
      artifact_id: "model-b",
      hardware_label: "Apple M4 Max 64GB",
      hardware_class: "apple-m4-max-64g",
      speed_tps: 65,
      pass_rate: 0.82,
    });
    const unknownSub = submission({
      id: 99,
      artifact_id: "model-unknown-hw",
      hardware_label: "Unknown Hardware",
      hardware_class: "unknown-hardware",
      speed_tps: 180,
      pass_rate: 0.95,
    });
    const unknownClassVariantSub = submission({
      id: 100,
      artifact_id: "model-unknown-variant",
      hardware_label: "Unknown Hardware",
      hardware_class: "  Unknown  ",
      speed_tps: 55,
      pass_rate: 0.7,
    });
    const validAgg = aggregate({
      artifact_id: "model-b",
      hardware_class: "apple-m4-max-64g",
    });
    const unknownAgg = aggregate({
      artifact_id: "model-unknown-hw",
      hardware_class: "unknown-hardware",
    });
    const unknownClassVariantAgg = aggregate({
      artifact_id: "model-unknown-variant",
      hardware_class: "  Unknown  ",
    });
    const emptyAgg = aggregate({
      artifact_id: "model-empty-hw",
      hardware_class: "   ",
    });

    const hw = buildHardwareIndex(
      [official({}), zotacOfficial],
      [validSub, unknownSub, unknownClassVariantSub],
      [validAgg, unknownAgg, unknownClassVariantAgg, emptyAgg],
    );
    const officialRows = [officialToRow(official({}), hw), officialToRow(zotacOfficial, hw)];
    const subRows = [submissionToRow(unknownSub, undefined, hw)];

    // Defense-in-depth filtering strips unknown hardware variants from aggregate rows
    const aggRows = filterAggregateRows(
      [validAgg, unknownAgg, unknownClassVariantAgg, emptyAgg],
      {},
      hw,
    );
    expect(aggRows).toHaveLength(1);
    expect(aggRows[0].hardwareKey).toBe(officialRows[0].hardwareKey);

    // summarize excludes unknown hardware from hardwareCount while keeping totalRuns
    const summary = summarize(officialRows, subRows);
    expect(summary.totalRuns).toBe(3);
    expect(summary.hardwareCount).toBe(2);
    expect(summary.bestSpeed).toMatchObject({
      tps: 180,
      hardware: "Unknown Hardware",
      hardwareKey: "unknown-hardware",
    });

    // hardwareOptions keeps unknown hardware for historical filtering, sorted strictly last (after Zotac)
    const options = hardwareOptions([...officialRows, ...subRows], hw, aggRows);
    expect(options.map((opt) => opt.key)).toEqual([
      "apple-m4-max-64gb",
      "zotac-rtx-5090-32gb",
      "unknown-hardware",
    ]);

    // Summary bar, toolbar, hardware group heading, and admin card localize/warn cleanly
    const $summaryZh = load(
      renderToStaticMarkup(createElement(BenchmarksSummaryBar, { summary, locale: "zh" })),
    );
    expect($summaryZh.root().text()).toContain("未识别硬件");
    expect($summaryZh.root().text()).not.toContain("Unknown Hardware");
    expect($summaryZh.root().text()).toContain("2 种硬件");

    const $summaryEn = load(
      renderToStaticMarkup(createElement(BenchmarksSummaryBar, { summary, locale: "en" })),
    );
    expect($summaryEn.root().text()).toContain("Unidentified hardware");
    expect($summaryEn.root().text()).not.toContain("Unknown Hardware");

    const $toolbarZh = load(
      renderToStaticMarkup(
        createElement(BenchmarksToolbar, {
          state: { ...DEFAULT_VIEW_STATE, hardware: "unknown-hardware" },
          onChange: () => {},
          onSort: () => {},
          hardwareOptions: options,
          engineOptions: [],
          quantOptions: [],
          suiteOptions: [],
          hasFilters: true,
          onResetFilters: () => {},
          locale: "zh",
        }),
      ),
    );
    const hwTriggerZh = $toolbarZh('button[aria-label="按硬件筛选"]');
    expect(hwTriggerZh.attr("aria-haspopup")).toBe("listbox");
    expect(hwTriggerZh.attr("data-active")).toBe("true");
    expect(hwTriggerZh.attr("title")).toBe("未识别硬件 (1)");
    expect(hwTriggerZh.text()).toContain("未识别硬件");
    expect(hwTriggerZh.text()).not.toContain("Unknown Hardware");

    const $toolbarEn = load(
      renderToStaticMarkup(
        createElement(BenchmarksToolbar, {
          state: { ...DEFAULT_VIEW_STATE, hardware: "unknown-hardware" },
          onChange: () => {},
          onSort: () => {},
          hardwareOptions: options,
          engineOptions: [],
          quantOptions: [],
          suiteOptions: [],
          hasFilters: true,
          onResetFilters: () => {},
          locale: "en",
        }),
      ),
    );
    const hwTriggerEn = $toolbarEn('button[aria-label="Filter by hardware"]');
    expect(hwTriggerEn.attr("aria-haspopup")).toBe("listbox");
    expect(hwTriggerEn.attr("data-active")).toBe("true");
    expect(hwTriggerEn.attr("title")).toBe("Unidentified hardware (1)");
    expect(hwTriggerEn.text()).toContain("Unidentified hardware");
    expect(hwTriggerEn.text()).not.toContain("Unknown Hardware");

    const hwGroups = groupRows(subRows, "hardware");
    const $headingZh = load(
      renderToStaticMarkup(
        createElement(GroupHeading, { group: hwGroups[0], groupBy: "hardware", locale: "zh" }),
      ),
    );
    expect($headingZh.root().text()).toContain("未识别硬件");
    expect($headingZh.root().text()).not.toContain("Unknown Hardware");

    const $headingEn = load(
      renderToStaticMarkup(
        createElement(GroupHeading, { group: hwGroups[0], groupBy: "hardware", locale: "en" }),
      ),
    );
    expect($headingEn.root().text()).toContain("Unidentified hardware");
    expect($headingEn.root().text()).not.toContain("Unknown Hardware");

    const adminItem: AdminBenchmarkRow = {
      id: 77,
      user_id: "11111111-1111-1111-1111-111111111111",
      github_login: "alice",
      trust_level: "standard",
      artifact_id: "model-unknown-hw",
      binding_confidence: "catalog_matched",
      engine: "llama-cpp",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off",
      speed_metric: "decode_tps",
      speed_tps: 45,
      passed: 80,
      total: 100,
      pass_rate: 0.8,
      hardware_label: "Unknown Hardware",
      hardware_class: "unknown-hardware",
      visibility: "public",
      note: "",
      status: "pending",
      reject_reason: null,
      reviewed_at: null,
      created_at: "2026-12-17T08:00:00Z",
    };
    const $adminUnknown = load(
      renderToStaticMarkup(
        createElement(AdminBenchmarkCard, { item: adminItem, onMutated: async () => {} }),
      ),
    );
    expect($adminUnknown.root().text()).toContain("未识别硬件 · 不参与聚合");
    expect($adminUnknown.root().text()).toContain("不计入社区同硬件聚合；建议确认是否来自旧版 InferYard");

    const $adminKnown = load(
      renderToStaticMarkup(
        createElement(AdminBenchmarkCard, {
          item: {
            ...adminItem,
            hardware_label: "Apple M4 Max 64GB",
            hardware_class: "apple-m4-max-64g",
          },
          onMutated: async () => {},
        }),
      ),
    );
    expect($adminKnown.root().text()).not.toContain("未识别硬件 · 不参与聚合");
  });

  it("keeps valid hardware aggregates regardless of submission order and preserves single-field unknown identity", () => {
    const valid = submission({
      id: 201,
      hardware_class: "apple-m4-max-64g",
      hardware_label: "Apple M4 Max 64GB",
    });
    const unknownLabel = submission({
      id: 202,
      hardware_class: "apple-m4-max-64g",
      hardware_label: "Unknown Hardware",
    });
    const unknownClass = submission({
      id: 203,
      hardware_class: "unknown-hardware",
      hardware_label: "Apple M4 Max 64GB",
    });
    const agg = aggregate({ hardware_class: "apple-m4-max-64g" });

    for (const order of [
      [valid, unknownLabel],
      [unknownLabel, valid],
    ]) {
      const hw = buildHardwareIndex([], order, [agg]);
      expect(hw.resolve("apple-m4-max-64g")).toBe("apple-m4-max-64gb");
      const aggRows = filterAggregateRows([agg], {}, hw);
      expect(aggRows).toHaveLength(1);
      expect(aggRows[0]?.hardwareLabel).toBe("Apple M4 Max 64GB");

      const unknownRow = submissionToRow(unknownLabel, undefined, hw);
      expect(isUnknownHardware(unknownRow.hardwareKey, unknownRow.hardwareLabel)).toBe(true);
      expect(summarize([], [unknownRow]).hardwareCount).toBe(0);
    }

    // One unlabeled submission with a valid hardware_class must never blackhole aggregates for that hardware_class
    const unlabeledOnlyHw = buildHardwareIndex([], [unknownLabel], [agg]);
    expect(unlabeledOnlyHw.resolve("apple-m4-max-64g")).toBe("apple-m4-max-64g");
    const preservedAggs = filterAggregateRows([agg], {}, unlabeledOnlyHw);
    expect(preservedAggs).toHaveLength(1);
    expect(preservedAggs[0]?.hardwareKey).toBe("apple-m4-max-64g");
    expect(preservedAggs[0]?.hardwareLabel).toBe("Apple M4 Max 64G");
    const unlabeledRow = submissionToRow(unknownLabel, undefined, unlabeledOnlyHw);
    expect(unlabeledRow.hardwareKey).toBe("unknown-hardware");
    expect(unlabeledRow.hardwareLabel).toBe("Unknown Hardware");
    expect(summarize([], [unlabeledRow]).hardwareCount).toBe(0);

    // Same regression guard for discrete GPU hardware_class (e.g. rtx-4090-24gb)
    const poisonedRtxSub = submission({
      id: 204,
      hardware_class: "rtx-4090-24gb",
      hardware_label: "Unknown Hardware",
    });
    const validRtxAgg = aggregate({ hardware_class: "rtx-4090-24gb", sample_count: 15, contributor_count: 8 });
    const rtxHw = buildHardwareIndex([], [poisonedRtxSub], [validRtxAgg]);
    const rtxAggRows = filterAggregateRows([validRtxAgg], {}, rtxHw);
    expect(rtxAggRows).toHaveLength(1);
    expect(rtxAggRows[0]?.hardwareKey).toBe("rtx-4090-24gb");
    expect(rtxAggRows[0]?.hardwareLabel).toBe("RTX 4090 24GB");

    const singleFieldHw = buildHardwareIndex([], [unknownClass], []);
    const yRow = submissionToRow(unknownClass, undefined, singleFieldHw);
    expect(isUnknownHardware(yRow.hardwareKey, yRow.hardwareLabel)).toBe(true);
    expect(yRow.hardwareKey).toBe("unknown-hardware");
    expect(summarize([], [yRow]).hardwareCount).toBe(0);
  });

  it("ignores NaN, Infinity, negative, and out-of-range metrics in summarize()", () => {
    const hw = buildHardwareIndex([], [], []);
    const poisoned = {
      ...officialToRow(
        official({
          id: "poisoned",
          artifact_id: "corrupt-model",
          model_title: "Corrupt",
          pass_rate: Number.NaN,
          speed_tps: Number.NaN,
          latency_p50_ms: Number.NaN,
          peak_mem_bytes: Number.NaN,
          peak_gpu_mem_bytes: Number.POSITIVE_INFINITY,
        }),
        hw,
      ),
      sampleCount: Number.NaN,
    };
    const negative = {
      ...officialToRow(
        official({
          id: "neg",
          artifact_id: "neg-model",
          model_title: "Bogus",
          pass_rate: 1.5,
          speed_tps: -20,
          latency_p50_ms: -50,
          peak_mem_bytes: -5_000_000_000,
          peak_gpu_mem_bytes: 5_000_000_100,
        }),
        hw,
      ),
      sampleCount: -3,
    };
    const valid = {
      ...officialToRow(
        official({
          id: "good",
          artifact_id: "good-model",
          model_title: "Good Model",
          pass_rate: 0.92,
          speed_tps: 145,
          latency_p50_ms: 150,
          peak_mem_bytes: 4_000_000_000,
          peak_gpu_mem_bytes: null,
        }),
        hw,
      ),
      sampleCount: 10,
    };

    const summary = summarize([poisoned, negative, valid], null);
    expect(summary.officialCount).toBe(10);
    expect(summary.totalRuns).toBe(10);
    expect(summary.bestPass).toMatchObject({ rate: 0.92, label: "Good Model" });
    expect(summary.bestSpeed).toMatchObject({ tps: 145, label: "Good Model" });
    expect(summary.bestLatency).toMatchObject({ ms: 150, label: "Good Model" });
    expect(summary.lowestMemory).toMatchObject({
      bytes: 4_000_000_000,
      ram: 4_000_000_000,
      vram: null,
      label: "Good Model",
    });
  });
});
