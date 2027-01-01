import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarksTrackTable } from "@/components/site/benchmarks-track-table";
import {
  aggregateToRow,
  buildHardwareIndex,
  submissionToRow,
} from "@/modules/community/benchmark-rows";
import { defaultTrackViewState } from "@/modules/community/benchmark-track-url";
import { buildUnifiedDataset, selectTrackEntries } from "@/modules/community/benchmark-unified";

import { aggregate, submission } from "./benchmark-test-fixtures";

describe("legacy query fallback metric normalization", () => {
  const hw = buildHardwareIndex([], [], []);

  it("normalizes omitted latency and memory columns to null without rendering empty metric labels", () => {
    const legacyAggregate = { ...aggregate({}) };
    for (const key of ["median_peak_mem_bytes", "median_peak_gpu_mem_bytes", "median_latency_p50_ms"]) {
      expect(Reflect.deleteProperty(legacyAggregate, key)).toBe(true);
    }

    const legacySubmission = { ...submission({}) };
    for (const key of ["peak_mem_bytes", "peak_gpu_mem_bytes", "latency_p50_ms", "latency_p95_ms"]) {
      expect(Reflect.deleteProperty(legacySubmission, key)).toBe(true);
    }

    const aggRow = aggregateToRow(legacyAggregate, undefined, hw);
    const subRow = submissionToRow(legacySubmission, undefined, hw);
    expect([aggRow.peakMemBytes, aggRow.peakGpuMemBytes, aggRow.latencyP50Ms]).toEqual([null, null, null]);
    expect([subRow.peakMemBytes, subRow.peakGpuMemBytes, subRow.latencyP50Ms, subRow.latencyP95Ms]).toEqual([null, null, null, null]);

    const zeroRow = submissionToRow(submission({ peak_mem_bytes: 0, latency_p50_ms: 0 }), undefined, hw);
    expect([zeroRow.peakMemBytes, zeroRow.latencyP50Ms]).toEqual([0, 0]);

    const dataset = buildUnifiedDataset({
      official: [],
      aggregates: [legacyAggregate],
      submissions: [legacySubmission],
      artifactMeta: {},
    });
    const { entries } = selectTrackEntries(dataset, "core", defaultTrackViewState("core"));
    const $ = load(
      renderToStaticMarkup(
        createElement(BenchmarksTrackTable, {
          track: "core",
          entries,
          sort: { key: "pass_rate", dir: "desc" },
          onSort: () => {},
          activeRunKey: null,
          onSelectEntry: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
        }),
      ),
    );
    expect($("tbody").text()).not.toMatch(/P50|P95|RAM|VRAM/);
  });
});
