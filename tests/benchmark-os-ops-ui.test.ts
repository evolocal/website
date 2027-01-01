import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarksTrackTable } from "@/components/site/benchmarks-track-table";
import {
  buildHardwareIndex,
  officialToRow,
  sortRows,
} from "@/modules/community/benchmark-rows";
import { defaultTrackViewState } from "@/modules/community/benchmark-track-url";
import { buildUnifiedDataset, selectTrackEntries } from "@/modules/community/benchmark-unified";
import {
  applyViewStatePatch,
  parseViewState,
  serializeViewState,
} from "@/modules/community/benchmark-url-state";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";

function official(overrides: Partial<OfficialBenchmarkEntry> = {}): OfficialBenchmarkEntry {
  return {
    id: "os1",
    artifact_id: "model-os-1",
    model_title: "Model OS 1",
    quantization: "Q4_K_M",
    model_publisher: "Acme",
    artifact_publisher: "",
    sources: [],
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-os-ops",
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "on",
    speed_metric: "decode_tps",
    speed_tps: 66.98,
    passed: 23,
    total: 30,
    pass_rate: 23 / 30,
    peak_mem_bytes: 35_880_370_176,
    peak_gpu_mem_bytes: null,
    decode_tps: 66.98,
    output_tps: 56.56,
    latency_p50_ms: 17742.41,
    latency_p95_ms: 42484.19,
    context_size: 32768,
    hardware_label: "Apple M5 Pro 64GB",
    measured_at: "2026-12-16T11:45:33Z",
    ...overrides,
  };
}

describe("zh-os-ops track table, sorting & URL state", () => {
  const hw = buildHardwareIndex([official()], [], []);

  it("renders OS columns in BenchmarksTrackTable and sorts rows by OS pass rates", () => {
    const entryFull = official({
      id: "os1",
      artifact_id: "model-os-1",
      category_scores: {
        os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
        os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
        os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
      },
    });
    const entryPartial = official({
      id: "os2",
      artifact_id: "model-os-2",
      passed: 17,
      total: 20,
      pass_rate: 0.85,
      category_scores: { os_windows: { passed: 9, total: 10, pass_rate: 0.9 } },
    });
    const entryMissing = official({ id: "os3", artifact_id: "model-os-3", pass_rate: 0.5 });

    const dataset = buildUnifiedDataset({
      official: [entryFull, entryPartial, entryMissing],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const { entries } = selectTrackEntries(dataset, "os-ops", defaultTrackViewState("os-ops"));
    const $os = load(
      renderToStaticMarkup(
        createElement(BenchmarksTrackTable, {
          track: "os-ops",
          entries,
          sort: { key: "os_macos", dir: "desc" },
          onSort: () => {},
          activeRunKey: null,
          onSelectEntry: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
          locale: "en",
        }),
      ),
    );
    const headers = $os("thead th").map((_, el) => $os(el).text().trim()).get();
    expect(headers).toEqual(expect.arrayContaining(["Windows", "Linux", "macOS"]));
    expect($os("tbody").text()).toContain("60.0%");
    expect($os("tbody").text()).toContain("80.0%");
    expect($os("tbody").text()).toContain("90.0%");
    expect($os("tbody tr")).toHaveLength(3);
    expect($os("ul li")).toHaveLength(3);

    const osFull = officialToRow(entryFull, hw);
    const osPartial = officialToRow(entryPartial, hw);
    const osMissing = officialToRow(entryMissing, hw);

    expect(sortRows([osFull, osMissing, osPartial], { key: "os_windows", dir: "desc" }).map((r) => r.artifactId)).toEqual([
      "model-os-2",
      "model-os-1",
      "model-os-3",
    ]);
    expect(sortRows([osPartial, osMissing, osFull], { key: "os_macos", dir: "desc" }).map((r) => r.artifactId)).toEqual([
      "model-os-1",
      "model-os-2",
      "model-os-3",
    ]);
  });

  it("supports OS sort keys in URL state and resets them when leaving zh-os-ops", () => {
    const osState = parseViewState("suite=zh-os-ops&sort=os_linux&dir=desc");
    expect(osState).toMatchObject({ suite: "zh-os-ops", sort: "os_linux", dir: "desc" });
    expect(serializeViewState(osState)).toBe("suite=zh-os-ops&sort=os_linux");
    expect(parseViewState("sort=os_linux")).toMatchObject({ suite: "all", sort: "pass_rate" });
    expect(applyViewStatePatch(osState, { suite: "zh-core" })).toMatchObject({
      suite: "zh-core",
      sort: "pass_rate",
      dir: "desc",
    });
  });
});
