import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import {
  aggregateToRow,
  buildHardwareIndex,
  submissionToRow,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";

import { aggregate, submission } from "./benchmark-test-fixtures";

function renderTable(kind: BenchmarkTab, row: BenchmarkRow) {
  return load(renderToStaticMarkup(createElement(BenchmarkTable, {
    kind,
    groups: groupRows([row], "none"),
    groupBy: "none",
    showRank: false,
    sort: { key: "pass_rate", dir: "desc" },
    onSort: () => {},
    unit: "条",
  })));
}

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

    for (const [kind, row] of [["aggregates", aggRow], ["submissions", subRow]] as const) {
      const $ = renderTable(kind, row);
      expect($("tbody").text()).not.toMatch(/P50|P95|RAM|VRAM/);
    }
  });
});
