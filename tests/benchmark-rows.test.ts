import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import {
  aggregateToRow,
  buildHardwareIndex,
  filterRows,
  hardwareOptions,
  officialToRow,
  resolveSubmissionMeta,
  sortRows,
  submissionToRow,
  summarize,
  type BenchmarkFilters,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import { facetOptions, groupRows, resolveGroupBy } from "@/modules/community/benchmark-dimensions";
import {
  DEFAULT_VIEW_STATE,
  hasActiveFilters,
  parseViewState,
  serializeViewState,
} from "@/modules/community/benchmark-url-state";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";
import { fetchAllPages } from "@/modules/community/paged-fetch";

function official(overrides: Partial<OfficialBenchmarkEntry>): OfficialBenchmarkEntry {
  return {
    id: "o1",
    artifact_id: "model-a",
    model_title: "Model A",
    quantization: "Q4_K_M",
    model_publisher: "acme",
    artifact_publisher: "",
    sources: [{ platform: "huggingface", repo: "acme/model-a", url: "https://huggingface.co/acme/model-a" }],
    hardware_label: "Apple M4 Max 64GB",
    engine: "llama.cpp",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 50,
    passed: 90,
    total: 100,
    pass_rate: 0.9,
    peak_mem_bytes: null,
    peak_gpu_mem_bytes: null,
    decode_tps: 50,
    output_tps: null,
    latency_p50_ms: null,
    latency_p95_ms: null,
    context_size: null,
    measured_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function submission(overrides: Partial<PublicBenchmarkSubmission>): PublicBenchmarkSubmission {
  return {
    id: 1,
    artifact_id: "model-b",
    engine: "mlx",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 30,
    passed: 80,
    total: 100,
    pass_rate: 0.8,
    peak_mem_bytes: null,
    peak_gpu_mem_bytes: null,
    decode_tps: null,
    output_tps: null,
    latency_p50_ms: null,
    latency_p95_ms: null,
    context_size: null,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
    visibility: "public",
    submitter_login: "alice",
    submitter_avatar_url: null,
    verified_at: "2026-11-05T00:00:00Z",
    created_at: "2026-11-04T00:00:00Z",
    ...overrides,
  };
}

function aggregate(overrides: Partial<PublicCommunityAggregate>): PublicCommunityAggregate {
  return {
    artifact_id: "model-b",
    hardware_class: "apple-m4-max-64g",
    engine: "mlx",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    median_tps: 31,
    p25_tps: 28,
    p75_tps: 34,
    median_pass_rate: 0.8,
    sample_count: 3,
    contributor_count: 2,
    updated_at: "2026-11-06T00:00:00Z",
    median_peak_mem_bytes: null,
    median_peak_gpu_mem_bytes: null,
    median_latency_p50_ms: null,
    ...overrides,
  };
}

const NO_FILTERS: BenchmarkFilters = {
  query: "",
  hardware: "all",
  platform: "all",
  reasoning: "all",
  engine: "all",
  quant: "all",
  suite: "all",
};

describe("榜单的桌面表格与手机列表", () => {
  const hw = buildHardwareIndex([], [], []);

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

  it("突出模型作者和推理引擎，题集仍可筛选，无需在每条成绩展示版本", () => {
    const row = officialToRow(official({}), hw);
    const $ = renderTable("official", row);
    for (const view of [$("tbody"), $("ul").first()]) {
      expect(view.find("strong").map((_, node) => $(node).text()).get()).toEqual(["acme", "llama.cpp"]);
      expect(view.text()).not.toMatch(/zh-core|3\.1\.0/);
    }
    expect(filterRows([row], { ...NO_FILTERS, suite: "zh-core" })).toEqual([row]);
  });

  it("署名用户的头像和名字一起链接至公开空间", () => {
    const avatar = "https://avatars.githubusercontent.com/u/1";
    const row = submissionToRow(submission({ submitter_avatar_url: avatar }), undefined, hw);
    const $ = renderTable("submissions", row);
    const links = $('a[href="/u?login=alice"]');
    expect(links).toHaveLength(2);
    expect(links.find(`img[src="${avatar}"]`)).toHaveLength(2);
    expect(links.first().text()).toContain("@alice");
  });

  it("匿名记录只展示匿名署名和日期（支持中英文）", () => {
    const row = submissionToRow(submission({ visibility: "anonymous", submitter_login: null }), undefined, hw);
    const $en = renderTable("submissions", row);
    expect($en('a[href^="/u?login="], img')).toHaveLength(0);
    expect($en("tbody").text()).toContain("Anonymous");
    expect($en("ul").text()).toContain("2026-11-05");

    const $zh = load(renderToStaticMarkup(createElement(BenchmarkTable, {
      kind: "submissions",
      groups: groupRows([row], "none"),
      groupBy: "none",
      showRank: false,
      sort: { key: "pass_rate", dir: "desc" },
      onSort: () => {},
      unit: "条",
      locale: "zh",
    })));
    expect($zh("tbody").text()).toContain("匿名贡献者");
  });
});

describe("buildHardwareIndex", () => {
  it("maps community hardware classes onto the same key as official labels", () => {
    const hw = buildHardwareIndex([official({})], [submission({})], [aggregate({})]);
    const officialRow = officialToRow(official({}), hw);
    const aggRow = aggregateToRow(aggregate({}), undefined, hw);
    expect(aggRow.hardwareKey).toBe(officialRow.hardwareKey);
    expect(aggRow.hardwareLabel).toBe("Apple M4 Max 64GB");
    expect(aggRow.speedRange).toBe("28–34");
  });

  it("falls back to a readable label for aggregate-only hardware", () => {
    const hw = buildHardwareIndex([], [], [aggregate({ hardware_class: "nvidia-rtx-4090-24gb" })]);
    const row = aggregateToRow(aggregate({ hardware_class: "nvidia-rtx-4090-24gb" }), undefined, hw);
    expect(row.hardwareLabel).toBe("Nvidia RTX 4090 24GB");
  });
});

describe("filterRows", () => {
  const hw = buildHardwareIndex([official({})], [], []);
  const rows = [
    officialToRow(official({ id: "1" }), hw),
    officialToRow(
      official({ id: "2", artifact_id: "model-c", model_title: "Model C", model_publisher: "other", sources: [], reasoning_mode: "on", hardware_label: "RTX 4090" }),
      hw,
    ),
  ];

  it("filters by reasoning, platform, hardware and query", () => {
    expect(filterRows(rows, { ...NO_FILTERS, reasoning: "on" }).map((r) => r.artifactId)).toEqual(["model-c"]);
    expect(filterRows(rows, { ...NO_FILTERS, platform: "huggingface" }).map((r) => r.artifactId)).toEqual(["model-a"]);
    expect(filterRows(rows, { ...NO_FILTERS, hardware: rows[1].hardwareKey }).map((r) => r.artifactId)).toEqual(["model-c"]);
    expect(filterRows(rows, { ...NO_FILTERS, query: "4090" }).map((r) => r.artifactId)).toEqual(["model-c"]);
    expect(filterRows(rows, { ...NO_FILTERS, query: "acme" }).map((r) => r.artifactId)).toEqual(["model-a"]);
  });
});

describe("sortRows", () => {
  const hw = buildHardwareIndex([], [], []);
  const rows = [
    officialToRow(official({ id: "a", pass_rate: 0.5, speed_tps: 90 }), hw),
    officialToRow(official({ id: "b", pass_rate: null, speed_tps: null }), hw),
    officialToRow(official({ id: "c", pass_rate: 0.9, speed_tps: 10 }), hw),
  ];
  const ids = (list: typeof rows) => list.map((r) => r.key.replace("official:", ""));

  it("sorts descending and ascending while keeping missing values last", () => {
    expect(ids(sortRows(rows, { key: "pass_rate", dir: "desc" }))).toEqual(["c", "a", "b"]);
    expect(ids(sortRows(rows, { key: "pass_rate", dir: "asc" }))).toEqual(["a", "c", "b"]);
    expect(ids(sortRows(rows, { key: "speed", dir: "desc" }))).toEqual(["a", "c", "b"]);
    expect(ids(sortRows(rows, { key: "speed", dir: "asc" }))).toEqual(["c", "a", "b"]);
  });
});

describe("groupRows", () => {
  it("keeps one group per model led by its best configuration", () => {
    const hw = buildHardwareIndex([], [], []);
    const sorted = sortRows(
      [
        officialToRow(official({ id: "1", pass_rate: 0.7 }), hw),
        officialToRow(official({ id: "2", artifact_id: "model-z", pass_rate: 0.8 }), hw),
        officialToRow(official({ id: "3", pass_rate: 0.95 }), hw),
      ],
      { key: "pass_rate", dir: "desc" },
    );
    const groups = groupRows(sorted, "model");
    expect(groups.map((g) => g.key)).toEqual(["model-a", "model-z"]);
    expect(groups[0].lead.key).toBe("official:3");
    expect(groups[0].rest.map((r) => r.key)).toEqual(["official:1"]);
  });
});

describe("dimension grouping, facets and resource metrics", () => {
  const GB = 1024 ** 3;
  const hw = buildHardwareIndex([], [], []);
  const rows = [
    officialToRow(official({ id: "a", peak_mem_bytes: 8 * GB, latency_p50_ms: 900 }), hw),
    officialToRow(
      official({
        id: "b",
        engine: "vllm",
        hardware_label: "RTX 4090 24GB",
        peak_mem_bytes: 2 * GB,
        peak_gpu_mem_bytes: 3 * GB,
        latency_p50_ms: 400,
      }),
      hw,
    ),
    officialToRow(official({ id: "c", artifact_id: "model-z", quantization: "" }), hw),
  ];

  it("groups by hardware and engine with readable labels", () => {
    const byHw = groupRows(rows, "hardware");
    expect(byHw.map((g) => g.label)).toEqual(["Apple M4 Max 64GB", "RTX 4090 24GB"]);
    expect(byHw[0].rest).toHaveLength(1);
    expect(groupRows(rows, "engine").map((g) => g.key)).toEqual(["llama.cpp", "vllm"]);
    expect(groupRows(rows, "none")).toHaveLength(3);
  });

  it("defaults to model grouping except on the submissions tab", () => {
    expect(resolveGroupBy("auto", "official")).toBe("model");
    expect(resolveGroupBy("auto", "submissions")).toBe("none");
    expect(resolveGroupBy("engine", "submissions")).toBe("engine");
  });

  it("filters by engine and quantization facets", () => {
    expect(filterRows(rows, { ...NO_FILTERS, engine: "vllm" }).map((r) => r.key)).toEqual(["official:b"]);
    expect(filterRows(rows, { ...NO_FILTERS, quant: "unlabeled" }).map((r) => r.key)).toEqual(["official:c"]);
    expect(facetOptions(rows, "quant")).toEqual([
      { key: "q4_k_m", label: "Q4_K_M", count: 2 },
      { key: "unlabeled", label: "未标注量化", count: 1 },
    ]);
  });

  it("sorts by combined RAM + VRAM footprint ascending with missing values last", () => {
    const sorted = sortRows(rows, { key: "memory", dir: "asc" });
    expect(sorted.map((r) => r.key)).toEqual(["official:b", "official:a", "official:c"]);
    expect(sortRows(rows, { key: "latency", dir: "asc" })[0].key).toBe("official:b");
  });

  it("summarizes lowest footprint, lowest latency and dimension coverage", () => {
    const summary = summarize(rows, []);
    expect(summary.lowestMemory).toMatchObject({ bytes: 5 * GB, ram: 2 * GB, vram: 3 * GB });
    expect(summary.bestLatency).toMatchObject({ ms: 400, hardware: "RTX 4090 24GB" });
    expect(summary.engineCount).toBe(2);
    expect(summary.quantCount).toBe(1);
  });

  it("derives decode/output throughput for legacy submissions", () => {
    const row = submissionToRow(submission({ speed_metric: "output_tps", speed_tps: 12 }), undefined, hw);
    expect(row.outputTps).toBe(12);
    expect(row.decodeTps).toBeNull();
  });

  it("falls back to submitted model identity when the artifact is not in the catalog", () => {
    const unmatched = submission({
      artifact_id: "Balanced",
      model_title: "Qwen4-35B-A3B Balanced",
      model_quantization: "IQ3_XXS",
      model_publisher: "Qwen",
    });
    expect(submissionToRow(unmatched, undefined, hw).meta).toEqual({
      title: "Qwen4-35B-A3B Balanced",
      quantization: "IQ3_XXS",
      model_publisher: "Qwen",
      artifact_publisher: "",
      sources: [],
    });

    const catalogMeta = {
      title: "Catalog Title",
      quantization: "Q4_K_M",
      model_publisher: "Org",
      artifact_publisher: "",
      sources: [],
    };
    expect(submissionToRow(unmatched, catalogMeta, hw).meta).toBe(catalogMeta);
    expect(submissionToRow(submission({ model_title: "  " }), undefined, hw).meta).toBeUndefined();
    expect(
      resolveSubmissionMeta({
        artifact_id: "trunk40-UD-IQ4_XS",
        model_title: null,
        model_quantization: "UD-IQ4_XS",
        model_publisher: "Qwen",
      }),
    ).toEqual({
      title: "trunk40-UD-IQ4_XS",
      quantization: "UD-IQ4_XS",
      model_publisher: "Qwen",
      artifact_publisher: "",
      sources: [],
    });
  });
});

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
});

describe("benchmark URL state", () => {
  it("round-trips non-default values and omits defaults", () => {
    expect(serializeViewState(DEFAULT_VIEW_STATE)).toBe("");
    const state = {
      ...DEFAULT_VIEW_STATE,
      tab: "aggregates" as const,
      query: "qwen",
      hardware: "apple-m4-max-64gb",
      engine: "vllm",
      quant: "q4_k_m",
      suite: "zh-core",
      group: "hardware" as const,
      sort: "memory" as const,
      dir: "asc" as const,
    };
    expect(parseViewState(serializeViewState(state))).toEqual(state);
    expect(hasActiveFilters(state)).toBe(true);
  });

  it("ignores unknown enum values", () => {
    expect(parseViewState("tab=nope&sort=x&dir=up&platform=github&group=chip")).toEqual(DEFAULT_VIEW_STATE);
  });
});

describe("fetchAllPages", () => {
  const source = Array.from({ length: 25 }, (_, i) => i);
  const pager =
    (count: number | null) =>
    async (from: number, to: number, withCount: boolean) => ({
      data: source.slice(from, to + 1),
      error: null,
      count: withCount ? count : null,
    });

  it("loads every page until the reported total", async () => {
    const res = await fetchAllPages(pager(25), { pageSize: 10 });
    expect(res.rows).toHaveLength(25);
    expect(res.total).toBe(25);
  });

  it("stops at the cap and reports the true total", async () => {
    const res = await fetchAllPages(pager(25), { pageSize: 10, cap: 15 });
    expect(res.rows).toHaveLength(15);
    expect(res.total).toBe(25);
  });

  it("falls back to short-page detection without a count", async () => {
    const res = await fetchAllPages(pager(null), { pageSize: 10 });
    expect(res.rows).toHaveLength(25);
  });

  it("surfaces query errors", async () => {
    await expect(
      fetchAllPages(async () => ({ data: null, error: { message: "boom" }, count: null })),
    ).rejects.toThrow("boom");
  });
});
