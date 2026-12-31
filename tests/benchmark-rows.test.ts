import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import {
  computeDecodeDecay,
  formatCompactTokens,
  formatContextDepthRange,
} from "@/modules/community/agent-interaction";
import { facetOptions, groupRows, resolveGroupBy } from "@/modules/community/benchmark-dimensions";
import {
  aggregateToRow,
  buildHardwareIndex,
  filterRows,
  memoryFootprint,
  officialToRow,
  resolveSubmissionMeta,
  sortRows,
  submissionToRow,
  summarize,
  type BenchmarkFilters,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import {
  DEFAULT_VIEW_STATE,
  clearedFilters,
  hasActiveFilters,
  parseViewState,
  serializeViewState,
} from "@/modules/community/benchmark-url-state";
import {
  formatBytes,
  formatContext,
  formatLatency,
  formatResourceSummary,
} from "@/modules/community/metric-format";
import { parseCategoryScores } from "@/modules/community/os-ops";
import { fetchAllPages } from "@/modules/community/paged-fetch";

import { aggregate, official, submission } from "./benchmark-test-fixtures";

const NO_FILTERS: BenchmarkFilters = {
  query: "",
  hardware: "all",
  platform: "all",
  reasoning: "all",
  tuning: "all",
  engine: "all",
  quant: "all",
  suite: "all",
  agent: "all",
  contextTier: "all",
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
    expect($en('a[href^="/u?login="], img:not(.engine-logo__img)')).toHaveLength(0);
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
  it("filters by tuning status (all, tuned, exact)", () => {
    const tunedExact = officialToRow(
      official({
        id: "t-exact",
        artifact_id: "model-exact",
        launch_config: { tuning: { source: "strata_auto", answer_class: "exact", gain_pct: 24.6 } },
      }),
      hw,
    );
    const tunedLossy = officialToRow(
      official({
        id: "t-lossy",
        artifact_id: "model-lossy",
        launch_config: { tuning: { source: "llama_cpp_auto", answer_class: "quality", gain_pct: 31.2 } },
      }),
      hw,
    );
    const untuned = officialToRow(official({ id: "t-none", artifact_id: "model-plain" }), hw);
    const list = [tunedExact, tunedLossy, untuned];

    expect(filterRows(list, NO_FILTERS).map((r) => r.artifactId)).toEqual(["model-exact", "model-lossy", "model-plain"]);
    expect(filterRows(list, { ...NO_FILTERS, tuning: "tuned" }).map((r) => r.artifactId)).toEqual(["model-exact", "model-lossy"]);
    expect(filterRows(list, { ...NO_FILTERS, tuning: "exact" }).map((r) => r.artifactId)).toEqual(["model-exact"]);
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

  it("sorts tuning_gain with gain_pct rows first, gainless tuned rows next, and untuned rows last in both directions", () => {
    const tuningRows = [
      officialToRow(official({ id: "untuned-high", pass_rate: 0.99, speed_tps: 120 }), hw),
      officialToRow(
        official({
          id: "tuned-no-gain",
          pass_rate: 0.85,
          launch_config: { tuning: { source: "strata_auto", answer_class: "exact" } },
        }),
        hw,
      ),
      officialToRow(
        official({
          id: "gain-low",
          pass_rate: 0.8,
          launch_config: { tuning: { source: "llama_cpp_auto", answer_class: "exact", gain_pct: 8.5 } },
        }),
        hw,
      ),
      officialToRow(
        official({
          id: "gain-high",
          pass_rate: 0.75,
          launch_config: { tuning: { source: "strata_auto", answer_class: "exact", gain_pct: 24.6 } },
        }),
        hw,
      ),
    ];

    expect(ids(sortRows(tuningRows, { key: "tuning_gain", dir: "desc" }))).toEqual([
      "gain-high",
      "gain-low",
      "tuned-no-gain",
      "untuned-high",
    ]);
    expect(ids(sortRows(tuningRows, { key: "tuning_gain", dir: "asc" }))).toEqual([
      "gain-low",
      "gain-high",
      "tuned-no-gain",
      "untuned-high",
    ]);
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

  it("sorts by accelerator-aware primary memory footprint ascending with missing values last", () => {
    expect(sortRows(rows, { key: "memory", dir: "asc" }).map((r) => r.key)).toEqual(["official:b", "official:a", "official:c"]);
    expect(sortRows(rows, { key: "latency", dir: "asc" })[0].key).toBe("official:b");
    const unified = officialToRow(official({ id: "u", hardware_label: "Apple M4 Max 64GB", peak_mem_bytes: 18 * GB, peak_gpu_mem_bytes: 16 * GB }), hw);
    expect(memoryFootprint(unified)).toBe(18 * GB);
    expect(memoryFootprint(rows[1]!)).toBe(3 * GB);
  });

  it("summarizes lowest footprint, lowest latency and dimension coverage", () => {
    const summary = summarize(rows, []);
    expect(summary.lowestMemory).toMatchObject({ bytes: 3 * GB, ram: 2 * GB, vram: 3 * GB });
    expect(summary.bestLatency).toMatchObject({ ms: 400, hardware: "RTX 4090 24GB" });
    expect(summary.engineCount).toBe(2);
    expect(summary.quantCount).toBe(1);
    expect(summary.tunedCount).toBe(0);
    expect(summary.exactTunedCount).toBe(0);
    expect(summary.bestTunedGain).toBeNull();
  });

  it("summarizes tuning counts and prefers highest exact gain before falling back to any tuned gain", () => {
    const exactRow = officialToRow(
      official({
        id: "exact-1",
        model_title: "Qwen3 32B",
        hardware_label: "Apple M4 Max 128GB",
        speed_tps: 48.2,
        launch_config: {
          tuning: {
            source: "strata_auto",
            answer_class: "exact",
            gain_pct: 24.6,
            base_tps: 38.7,
            tuned_tps: 48.2,
          },
        },
      }),
      hw,
    );
    const lossyHigherRow = officialToRow(
      official({
        id: "lossy-1",
        model_title: "DeepSeek 14B",
        hardware_label: "RTX 3090 24GB",
        speed_tps: 91.4,
        launch_config: {
          tuning: {
            source: "llama_cpp_auto",
            answer_class: "quality",
            gain_pct: 31.2,
            base_tps: 69.7,
            tuned_tps: 91.4,
          },
        },
      }),
      hw,
    );
    const exactPreferred = summarize([exactRow, lossyHigherRow], []);
    expect(exactPreferred.tunedCount).toBe(2);
    expect(exactPreferred.exactTunedCount).toBe(1);
    expect(exactPreferred.bestTunedGain).toEqual({
      gainPct: 24.6,
      baseTps: 38.7,
      tunedTps: 48.2,
      answerClass: "exact",
      label: "Qwen3 32B",
      hardware: "Apple M4 Max 128GB",
      hardwareKey: "apple-m4-max-128gb",
    });

    const fallbackToLossy = summarize([lossyHigherRow], []);
    expect(fallbackToLossy.tunedCount).toBe(1);
    expect(fallbackToLossy.exactTunedCount).toBe(0);
    expect(fallbackToLossy.bestTunedGain).toMatchObject({
      gainPct: 31.2,
      answerClass: "quality",
      label: "DeepSeek 14B",
    });
  });

  it("derives decode/output throughput for legacy submissions", () => {
    const row = submissionToRow(submission({ speed_metric: "output_tps", speed_tps: 12 }), undefined, hw);
    expect(row.outputTps).toBe(12);
    expect(row.decodeTps).toBeNull();
  });

  it("maps scorerVersion and preserves zh-core categoryScores across official, submission, and aggregate rows", () => {
    const zhCoreScores = {
      instruction: { passed: 9, total: 10, pass_rate: 0.9 },
      extraction: { passed: 8, total: 10, pass_rate: 0.8 },
      qa: { passed: 7, total: 10, pass_rate: 0.7 },
      math: { passed: 6, total: 10, pass_rate: 0.6 },
      classification: { passed: 10, total: 10, pass_rate: 1 },
      structured: { passed: 5, total: 10, pass_rate: 0.5 },
      custom_eval: { passed: 4, total: 5, pass_rate: 0.8 },
    };

    const offRow = officialToRow(
      official({ scorer_version: "phase2.v3", category_scores: zhCoreScores }),
      hw,
    );
    expect(offRow.scorerVersion).toBe("phase2.v3");
    expect(Object.keys(offRow.categoryScores ?? {})).toEqual(Object.keys(zhCoreScores));
    expect(offRow.categoryScores?.instruction).toEqual({ passed: 9, total: 10, passRate: 0.9 });
    expect(offRow.categoryScores?.structured).toEqual({ passed: 5, total: 10, passRate: 0.5 });

    const offEmptyScorer = officialToRow(official({ scorer_version: "" }), hw);
    expect(offEmptyScorer.scorerVersion).toBeNull();

    const subRow = submissionToRow(
      submission({ scorer_version: "phase2.v2", category_scores: zhCoreScores }),
      undefined,
      hw,
    );
    expect(subRow.scorerVersion).toBe("phase2.v2");
    expect(Object.keys(subRow.categoryScores ?? {})).toEqual(Object.keys(zhCoreScores));
    expect(subRow.categoryScores?.math).toEqual({ passed: 6, total: 10, passRate: 0.6 });

    const aggRow = aggregateToRow(
      aggregate({
        scorer_version: "phase2.v3",
        median_category_pass_rates: {
          instruction: 0.9,
          extraction: 0.85,
          qa: 0.75,
          math: 0.65,
          classification: 0.95,
          structured: 0.55,
        },
      }),
      undefined,
      hw,
    );
    expect(aggRow.scorerVersion).toBe("phase2.v3");
    expect(aggRow.categoryScores).toEqual({
      instruction: { passed: null, total: null, passRate: 0.9 },
      extraction: { passed: null, total: null, passRate: 0.85 },
      qa: { passed: null, total: null, passRate: 0.75 },
      math: { passed: null, total: null, passRate: 0.65 },
      classification: { passed: null, total: null, passRate: 0.95 },
      structured: { passed: null, total: null, passRate: 0.55 },
    });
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

  it("round-trips tuning filter and tuning_gain sort and includes tuning in active/cleared filters", () => {
    const state = {
      ...DEFAULT_VIEW_STATE,
      tuning: "exact" as const,
      sort: "tuning_gain" as const,
      dir: "asc" as const,
    };
    const qs = serializeViewState(state);
    expect(qs).toContain("tuning=exact");
    expect(qs).toContain("sort=tuning_gain");
    expect(parseViewState(qs)).toEqual(state);
    expect(hasActiveFilters({ ...DEFAULT_VIEW_STATE, tuning: "tuned" })).toBe(true);
    expect(clearedFilters().tuning).toBe("all");
  });

  it("ignores unknown enum values", () => {
    expect(parseViewState("tab=nope&sort=x&dir=up&platform=github&tuning=weird&group=chip")).toEqual(
      DEFAULT_VIEW_STATE,
    );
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

describe("defensive leaderboard math, adapters, and metric formatters", () => {
  const hw = buildHardwareIndex([], [], []);

  it("treats NaN/Infinity as missing in sortRows and ignores negative/non-finite memory in memoryFootprint", () => {
    const low = officialToRow(official({ id: "low", pass_rate: 0.2, speed_tps: 20 }), hw);
    const nanRow = officialToRow(official({ id: "nan", pass_rate: Number.NaN, speed_tps: Number.POSITIVE_INFINITY }), hw);
    const high = officialToRow(official({ id: "high", pass_rate: 0.95, speed_tps: 80 }), hw);

    expect(sortRows([low, nanRow, high], { key: "pass_rate", dir: "desc" }).map((r) => r.key)).toEqual([
      "official:high",
      "official:low",
      "official:nan",
    ]);
    expect(sortRows([high, nanRow, low], { key: "pass_rate", dir: "asc" }).map((r) => r.key)).toEqual([
      "official:low",
      "official:high",
      "official:nan",
    ]);
    expect(sortRows([low, nanRow, high], { key: "speed", dir: "desc" }).map((r) => r.key)).toEqual([
      "official:high",
      "official:low",
      "official:nan",
    ]);

    const negRamRow = officialToRow(
      official({ id: "neg-ram", peak_mem_bytes: -5_000_000_000, peak_gpu_mem_bytes: 5_000_000_100 }),
      hw,
    );
    expect(memoryFootprint(negRamRow)).toBe(5_000_000_100);

    const allBadMemRow = officialToRow(
      official({ id: "bad-mem", peak_mem_bytes: Number.NaN, peak_gpu_mem_bytes: -100 }),
      hw,
    );
    expect(memoryFootprint(allBadMemRow)).toBeNull();
  });

  it("derives aggregate contextSize from validated launchConfig and guards undefined/non-finite p25/p75", () => {
    const invalidCtxRow = aggregateToRow(
      aggregate({
        suite: "agent-interaction",
        recommended_launch_config: { context_size: -999 },
      }),
      undefined,
      hw,
    );
    expect(invalidCtxRow.launchConfig).toBeNull();
    expect(invalidCtxRow.contextSize).toBeNull();
    expect(invalidCtxRow.key).not.toContain("-999");

    const missingRangeRow = aggregateToRow(
      aggregate({
        sample_count: 5,
        p25_tps: undefined as unknown as number | null,
        p75_tps: Number.NaN,
      }),
      undefined,
      hw,
    );
    expect(missingRangeRow.speedRange).toBeNull();
  });

  it("rejects negative/non-finite inputs in metric formatters and inconsistent category scores", () => {
    expect(formatBytes(-5 * 1024 ** 3)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatBytes(0)).toBe("0 MB");

    expect(formatLatency(-500)).toBe("—");
    expect(formatLatency(Number.NaN)).toBe("—");
    expect(formatLatency(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatLatency(0)).toBe("0 ms");

    expect(formatContext(Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatContext(Number.NaN)).toBeNull();
    expect(formatContext(-4096)).toBeNull();
    expect(formatContext(0)).toBeNull();
    expect(formatContext(8192)).toBe("8K ctx");

    expect(formatResourceSummary({ peak_mem_bytes: Number.NaN }, "en")).toBe("—");
    expect(formatResourceSummary({ peak_mem_bytes: -1024, peak_gpu_mem_bytes: 2 * 1024 ** 3 }, "en")).toBe(
      "VRAM 2.0 GB",
    );

    expect(parseCategoryScores({ os_linux: { passed: 0, total: 100, pass_rate: 1 } })).toBeNull();
    expect(parseCategoryScores({ os_linux: { passed: 12, total: 10, pass_rate: 0.8 } })).toBeNull();
    expect(
      parseCategoryScores({
        os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
        os_windows: { passed: 6, total: 10 },
      }),
    ).toEqual({
      os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
      os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
    });
  });

  it("formats zero context depth cleanly and sorts decode_curve before computing decay", () => {
    expect(formatCompactTokens(0)).toBe("0");
    expect(formatCompactTokens(-10)).toBe("—");
    expect(
      formatContextDepthRange({
        actual_context_min_tokens: 0,
        actual_context_median_tokens: 65536,
        actual_context_max_tokens: 131072,
      }),
    ).toBe("0 → 128K");
    expect(
      formatContextDepthRange({
        actual_context_min_tokens: 0,
        actual_context_median_tokens: 0,
        actual_context_max_tokens: 0,
      }),
    ).toBe("0");

    const decay = computeDecodeDecay([
      {
        bucket: "128k",
        min_tokens: 96000,
        max_tokens: 131072,
        turns: 2,
        decode_tps_median: 20,
        warm_ttft_median_ms: 500,
      },
      {
        bucket: "32k",
        min_tokens: 0,
        max_tokens: 32768,
        turns: 2,
        decode_tps_median: 40,
        warm_ttft_median_ms: 100,
      },
    ]);
    expect(decay).toEqual({ pct: -50, firstBucket: "32k", lastBucket: "128k" });
  });
});
