import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkCard as AdminBenchmarkCard } from "@/components/admin/views/benchmarks-view";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import type { AdminBenchmarkRow } from "@/modules/admin/client-types";
import {
  aggregateToRow,
  buildHardwareIndex,
  filterAggregateRows,
  hardwareOptions,
  isUnknownHardware,
  officialToRow,
  submissionToRow,
} from "@/modules/community/benchmark-rows";

import { aggregate, official, submission } from "./benchmark-test-fixtures";

describe("hardwareOptions & unknown hardware isolation", () => {
  it("counts primary and aggregate-only hardware in hardwareOptions", () => {
    const hw = buildHardwareIndex([official({})], [submission({})], [aggregate({ hardware_class: "rtx-3060-12g" })]);
    const officialRows = [officialToRow(official({}), hw)];
    const subRows = [submissionToRow(submission({ speed_tps: 120 }), undefined, hw)];
    const aggRows = [aggregateToRow(aggregate({ hardware_class: "rtx-3060-12g" }), undefined, hw)];
    const options = hardwareOptions([...officialRows, ...subRows], hw, aggRows);
    expect(options).toEqual([
      { key: officialRows[0].hardwareKey, label: "Apple M4 Max 64GB", count: 2 },
      { key: "rtx-3060-12g", label: "RTX 3060 12G", count: 1 },
    ]);
  });

  it("detects unknown hardware variants, excludes them from aggregates, and sinks them to the bottom of hardwareOptions", () => {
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

    const aggRows = filterAggregateRows(
      [validAgg, unknownAgg, unknownClassVariantAgg, emptyAgg],
      {},
      hw,
    );
    expect(aggRows).toHaveLength(1);
    expect(aggRows[0].hardwareKey).toBe(officialRows[0].hardwareKey);

    const options = hardwareOptions([...officialRows, ...subRows], hw, aggRows);
    expect(options.map((opt) => opt.key)).toEqual([
      "apple-m4-max-64gb",
      "zotac-rtx-5090-32gb",
      "unknown-hardware",
    ]);

    expect(formatHardwareDisplay(subRows[0].hardwareKey, subRows[0].hardwareLabel, "zh")).toBe(
      "未识别硬件",
    );
    expect(formatHardwareDisplay(subRows[0].hardwareKey, subRows[0].hardwareLabel, "en")).toBe(
      "Unidentified hardware",
    );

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
    }

    const unlabeledOnlyHw = buildHardwareIndex([], [unknownLabel], [agg]);
    expect(unlabeledOnlyHw.resolve("apple-m4-max-64g")).toBe("apple-m4-max-64g");
    const preservedAggs = filterAggregateRows([agg], {}, unlabeledOnlyHw);
    expect(preservedAggs).toHaveLength(1);
    expect(preservedAggs[0]?.hardwareKey).toBe("apple-m4-max-64g");
    expect(preservedAggs[0]?.hardwareLabel).toBe("Apple M4 Max 64G");
    const unlabeledRow = submissionToRow(unknownLabel, undefined, unlabeledOnlyHw);
    expect(unlabeledRow.hardwareKey).toBe("unknown-hardware");
    expect(unlabeledRow.hardwareLabel).toBe("Unknown Hardware");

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
  });
});
