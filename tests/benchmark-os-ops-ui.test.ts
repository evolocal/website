import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import {
  buildHardwareIndex,
  officialToRow,
  sortRows,
} from "@/modules/community/benchmark-rows";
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

describe("zh-os-ops adaptive table, sorting & URL state", () => {
  const hw = buildHardwareIndex([official()], [], []);

  it("renders stacked 3-OS breakdown in all-suites mode and expands sortable OS columns in zh-os-ops mode", () => {
    const osFull = officialToRow(
      official({
        id: "os1",
        artifact_id: "model-os-1",
        category_scores: {
          os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
          os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
          os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
        },
      }),
      hw,
    );
    const osPartial = officialToRow(
      official({
        id: "os2",
        artifact_id: "model-os-2",
        passed: 17,
        total: 20,
        pass_rate: 0.85,
        category_scores: { os_windows: { passed: 9, total: 10, pass_rate: 0.9 } },
      }),
      hw,
    );
    const osMissing = officialToRow(
      official({ id: "os3", artifact_id: "model-os-3", pass_rate: 0.5 }),
      hw,
    );

    const render = (suite: string, sortKey: "pass_rate" | "os_macos" = "pass_rate") =>
      load(
        renderToStaticMarkup(
          createElement(BenchmarkTable, {
            kind: "official",
            groups: groupRows([osFull, osPartial], "none"),
            groupBy: "none",
            showRank: false,
            sort: { key: sortKey, dir: "desc" },
            onSort: () => {},
            suite,
          }),
        ),
      );

    const $all = render("all");
    expect($all("thead th").map((_, el) => $all(el).text().trim()).get()).not.toContain("Windows");
    expect($all("tbody tr").eq(0).find("td").eq(2).attr("class")).toContain("w-32");
    expect($all("tbody tr").eq(0).find("td").eq(2).attr("class")).not.toContain("min-w-44");
    expect($all("tbody").text()).toContain("zh-os-ops");
    expect($all("tbody").text()).toMatch(/Windows.*6\/10.*Linux.*8\/10.*macOS.*9\/10/);
    expect($all("tbody tr").eq(1).text()).toMatch(/Windows.*9\/10.*Linux.*—.*macOS.*—/);
    expect($all("ul").first().text()).toContain("Windows");

    // All-missing zh-os-ops row still renders 3-OS placeholders ("—") on both desktop & mobile.
    const $missingAll = load(
      renderToStaticMarkup(
        createElement(BenchmarkTable, {
          kind: "official",
          groups: groupRows([osMissing], "none"),
          groupBy: "none",
          showRank: false,
          sort: { key: "pass_rate", dir: "desc" },
          onSort: () => {},
          suite: "all",
        }),
      ),
    );
    expect($missingAll("tbody tr").eq(0).text()).toMatch(/Windows.*—.*Linux.*—.*macOS.*—/);
    expect($missingAll("ul").first().text()).toMatch(/Windows.*—.*Linux.*—.*macOS.*—/);

    const $os = render("zh-os-ops", "os_macos");
    const headers = $os("thead th").map((_, el) => $os(el).text().trim()).get();
    const passIdx = headers.indexOf("Pass Rate");
    expect(headers.slice(passIdx + 1, passIdx + 4)).toEqual(["Windows", "Linux", "macOS"]);
    expect($os("tbody").text()).not.toContain("zh-os-ops");
    expect($os("tbody tr").eq(0).text()).toContain("60.0%");
    expect($os("tbody tr").eq(1).find("td").eq(4).text()).toBe("—");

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
