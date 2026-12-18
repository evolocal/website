import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HardwareBlock } from "@/components/site/benchmarks-cells";
import { InferYardGuide } from "@/components/site/benchmarks-inferyard";
import {
  BenchmarkRowDetail,
  formatDetailContext,
  formatDetailDate,
} from "@/components/site/benchmarks-row-detail";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import {
  aggregateToRow,
  buildHardwareIndex,
  officialToRow,
  submissionToRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";

const GB = 1024 ** 3;

function makeOfficial(overrides: Partial<OfficialBenchmarkEntry> = {}): OfficialBenchmarkEntry {
  return {
    id: "o-detail-1",
    artifact_id: "qwen3-8b-q4_k_m",
    model_title: "Qwen3 8B",
    quantization: "Q4_K_M",
    model_publisher: "Qwen",
    artifact_publisher: "",
    sources: [],
    hardware_label: "Apple M4 Max 64GB",
    engine: "llama.cpp",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "on",
    speed_metric: "decode_tps",
    speed_tps: 68.4,
    passed: 51,
    total: 60,
    pass_rate: 0.85,
    peak_mem_bytes: 6 * GB,
    peak_gpu_mem_bytes: 5 * GB,
    decode_tps: 68.4,
    output_tps: 54.2,
    latency_p50_ms: 820,
    latency_p95_ms: 2150,
    context_size: 8192,
    measured_at: "2026-12-16T11:45:33Z",
    category_scores: {
      structured: { passed: 8, total: 10, pass_rate: 0.8 },
      instruction: { passed: 9, total: 10, pass_rate: 0.9 },
      math: { passed: 7, total: 10, pass_rate: 0.7 },
      extraction: { passed: 10, total: 10, pass_rate: 1.0 },
      classification: { passed: 9, total: 10, pass_rate: 0.9 },
      qa: { passed: 8, total: 10, pass_rate: 0.8 },
      code_gen: { passed: 4, total: 5, pass_rate: 0.8 },
    },
    ...overrides,
  };
}

function makeAggregate(overrides: Partial<PublicCommunityAggregate> = {}): PublicCommunityAggregate {
  return {
    artifact_id: "qwen3-8b-q4_k_m",
    hardware_class: "apple-m4-max-64g",
    engine: "mlx",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "output_tps",
    median_tps: 42.5,
    p25_tps: 39,
    p75_tps: 46,
    median_pass_rate: 0.82,
    sample_count: 5,
    contributor_count: 3,
    updated_at: "2026-12-15",
    median_peak_mem_bytes: 7 * GB,
    median_peak_gpu_mem_bytes: null,
    median_latency_p50_ms: 1240,
    median_category_pass_rates: {
      instruction: 0.9,
      extraction: 0.85,
      qa: 0.8,
      math: 0.75,
      classification: 0.92,
      structured: 0.7,
    },
    ...overrides,
  };
}

function makeSubmission(
  overrides: Partial<PublicBenchmarkSubmission> = {},
): PublicBenchmarkSubmission {
  return {
    id: 42,
    artifact_id: "qwen3-8b-q4_k_m",
    engine: "llama.cpp",
    backend: "cuda",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 112.3,
    passed: 54,
    total: 60,
    pass_rate: 0.9,
    peak_mem_bytes: 4 * GB,
    peak_gpu_mem_bytes: 6 * GB,
    decode_tps: 112.3,
    output_tps: 98.1,
    latency_p50_ms: 510,
    latency_p95_ms: 1120,
    context_size: 16384,
    hardware_label: "NVIDIA RTX 4090 24GB",
    hardware_class: "nvidia-rtx-4090-24gb",
    visibility: "public",
    submitter_login: "alice",
    submitter_avatar_url: null,
    verified_at: "2026-12-17T08:30:00Z",
    created_at: "2026-12-17T08:00:00Z",
    category_scores: {
      instruction: { passed: 9, total: 10, pass_rate: 0.9 },
      extraction: { passed: 9, total: 10, pass_rate: 0.9 },
      qa: { passed: 9, total: 10, pass_rate: 0.9 },
      math: { passed: 9, total: 10, pass_rate: 0.9 },
      classification: { passed: 9, total: 10, pass_rate: 0.9 },
      structured: { passed: 9, total: 10, pass_rate: 0.9 },
    },
    ...overrides,
  };
}

describe("BenchmarkRowDetail", () => {
  const hw = buildHardwareIndex([makeOfficial()], [makeSubmission()], [makeAggregate()]);

  it("renders zh-core six-category breakdown in fixed order, test conditions, and summary boundary note in Chinese", () => {
    const row = officialToRow(makeOfficial(), hw);
    const $ = load(
      renderToStaticMarkup(createElement(BenchmarkRowDetail, { row, kind: "official", locale: "zh" })),
    );
    const text = $.root().text();

    // Test conditions & scope fields
    expect(text).toContain("测试条件与口径摘要");
    expect(text).toContain("zh-core · 3.1.0");
    expect(text).toContain("phase2.v3");
    expect(text).toContain("llama.cpp / metal");
    expect(text).toContain("开启");
    expect(text).toContain("8K (8,192 tokens)");
    expect(text).toContain("解码 68.4 tok/s");
    expect(text).toContain("端到端 54.2 tok/s");
    expect(text).toContain("主指标 decode_tps");
    expect(text).toContain("P50 820 ms · P95 2.15 s");
    expect(text).toContain("内存 6.0 GB · 显存 5.0 GB");
    expect(text).toContain("Apple M4 Max 64GB");
    expect(text).toContain("qwen3-8b-q4_k_m");
    expect(text).toContain("2026-12-16 11:45");

    // Category breakdown in fixed order + fallback unknown key
    const categoryLabels = $("dl")
      .eq(1)
      .find("dt")
      .map((_, el) => $(el).text().trim())
      .get();
    expect(categoryLabels).toEqual([
      "指令遵循",
      "信息提取",
      "知识问答",
      "数学计算",
      "文本分类",
      "结构化输出",
      "Code Gen",
    ]);
    const categoryText = $("dl").eq(1).text();
    expect(categoryText).toContain("90.0%");
    expect(categoryText).toContain("9/10");
    expect(categoryText).toContain("100.0%");
    expect(categoryText).toContain("10/10");
    expect(categoryText).toContain("70.0%");
    expect(categoryText).toContain("7/10");
    expect(categoryText).toContain("4/5");

    // Summary boundary note without forbidden review wording
    expect(text).toContain("当前页展示经核实的测评摘要，完整逐题明细与本地报告保留在运行设备本机。");
    expect(text).not.toMatch(/人工|签审|审核人|签字/);
  });

  it("renders English labels, aggregate IQR range, and date-only timestamps", () => {
    const row = aggregateToRow(makeAggregate(), undefined, hw);
    const $ = load(
      renderToStaticMarkup(createElement(BenchmarkRowDetail, { row, kind: "aggregates", locale: "en" })),
    );
    const text = $.root().text();

    expect(text).toContain("Test Conditions & Scope");
    expect(text).toContain("Category Breakdown");
    expect(text).toContain("Off");
    expect(text).toContain("Output 42.5 tok/s · P25–P75 39–46 tok/s");
    expect(text).toContain("Primary: output_tps");
    expect(text).toContain("2026-12-15");
    expect(text).toContain("n=5 · 3 users");
    expect(text).toContain(
      "This page displays verified benchmark summaries; full per-case breakdowns and local reports stay on the device that ran them.",
    );

    const categoryLabels = $("dl")
      .eq(1)
      .find("dt")
      .map((_, el) => $(el).text().trim())
      .get();
    expect(categoryLabels).toEqual([
      "Instruction",
      "Extraction",
      "QA",
      "Math",
      "Classification",
      "Structured",
    ]);
    // Medians have no passed/total fractions, only percentages
    expect($("dl").eq(1).text()).not.toContain("/10");
  });

  it("omits empty optional condition fields and hides category breakdown when absent", () => {
    const sparse = officialToRow(
      makeOfficial({
        scorer_version: "",
        context_size: null,
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
        latency_p50_ms: null,
        latency_p95_ms: null,
        speed_tps: null,
        decode_tps: null,
        output_tps: null,
        measured_at: "",
        category_scores: null,
      }),
      hw,
    );
    const $ = load(
      renderToStaticMarkup(createElement(BenchmarkRowDetail, { row: sparse, kind: "official", locale: "zh" })),
    );

    const conditionLabels = $("dl")
      .eq(0)
      .find("dt")
      .map((_, el) => $(el).text().trim())
      .get();
    expect(conditionLabels).not.toContain("评分器版本");
    expect(conditionLabels).not.toContain("上下文长度");
    expect(conditionLabels).not.toContain("速度指标明细");
    expect(conditionLabels).not.toContain("延迟细项");
    expect(conditionLabels).not.toContain("峰值资源");
    expect(conditionLabels).not.toContain("实测时间");
    expect($("dl")).toHaveLength(1);
    expect($.root().text()).not.toContain("题类分项得分");
  });

  it("formats context sizes and dates deterministically", () => {
    expect(formatDetailContext(8192)).toBe("8K (8,192 tokens)");
    expect(formatDetailContext(10000)).toBe("10,000 tokens");
    expect(formatDetailContext(null)).toBeNull();
    expect(formatDetailDate("2026-12-16T11:45:33Z")).toBe("2026-12-16 11:45");
    expect(formatDetailDate("2026-12-16")).toBe("2026-12-16");
    expect(formatDetailDate("  ")).toBeNull();
  });

  it("renders localized label and explanatory note for unknown hardware in HardwareBlock and BenchmarkRowDetail (zh & en)", () => {
    const unknownSub = makeSubmission({
      hardware_label: "Unknown Hardware",
      hardware_class: "unknown-hardware",
    });
    const unknownHw = buildHardwareIndex([], [unknownSub], []);
    const row = submissionToRow(unknownSub, undefined, unknownHw);

    const $cellZh = load(
      renderToStaticMarkup(createElement(HardwareBlock, { row, locale: "zh" })),
    );
    expect($cellZh.root().text()).toContain("未识别硬件");
    expect($cellZh.root().text()).toContain("未采集到设备型号，仅供参考且不参与同硬件聚合");
    expect($cellZh.root().text()).not.toContain("Unknown Hardware");
    expect($cellZh('[title="未采集到设备型号，仅供参考且不参与同硬件聚合"]')).toHaveLength(1);
    expect($cellZh.root().text()).not.toMatch(/人工|签审|审核人|签字/);

    const $cellEn = load(
      renderToStaticMarkup(createElement(HardwareBlock, { row, locale: "en" })),
    );
    expect($cellEn.root().text()).toContain("Unidentified hardware");
    expect($cellEn.root().text()).toContain(
      "Hardware model not captured; reference only, excluded from hardware aggregates",
    );
    expect($cellEn.root().text()).not.toContain("Unknown Hardware");
    expect(
      $cellEn(
        '[title="Hardware model not captured; reference only, excluded from hardware aggregates"]',
      ),
    ).toHaveLength(1);

    const $detailZh = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "zh" }),
      ),
    );
    expect($detailZh.root().text()).toContain("未识别硬件");
    expect($detailZh.root().text()).toContain("未采集到设备型号，仅供参考且不参与同硬件聚合");
    expect($detailZh.root().text()).not.toContain("Unknown Hardware");

    const $detailEn = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "en" }),
      ),
    );
    expect($detailEn.root().text()).toContain("Unidentified hardware");
    expect($detailEn.root().text()).toContain(
      "Hardware model not captured; reference only, excluded from hardware aggregates",
    );
    expect($detailEn.root().text()).not.toContain("Unknown Hardware");
  });
});

describe("BenchmarkTable row detail expansion & InferYardGuide project details link", () => {
  const hw = buildHardwareIndex([makeOfficial()], [makeSubmission()], [makeAggregate()]);

  it("renders accessible toggle controls collapsed by default and expands desktop + mobile detail panels across all tabs", () => {
    const cases: Array<{ kind: BenchmarkTab; row: ReturnType<typeof officialToRow> }> = [
      { kind: "official", row: officialToRow(makeOfficial(), hw) },
      { kind: "aggregates", row: aggregateToRow(makeAggregate(), undefined, hw) },
      { kind: "submissions", row: submissionToRow(makeSubmission(), undefined, hw) },
    ];

    for (const { kind, row } of cases) {
      const $collapsed = load(
        renderToStaticMarkup(
          createElement(BenchmarkTable, {
            kind,
            groups: groupRows([row], "none"),
            groupBy: "none",
            showRank: false,
            sort: { key: "pass_rate", dir: "desc" },
            onSort: () => {},
            locale: "zh",
          }),
        ),
      );
      expect($collapsed("tbody tr")).toHaveLength(1);
      expect($collapsed("tbody tr").first().attr("class")).toContain("cursor-pointer");
      expect($collapsed('tbody button[aria-expanded="false"]')).toHaveLength(1);
      expect($collapsed('tbody button[aria-expanded="false"]').attr("aria-controls")).toBeUndefined();
      expect($collapsed('ul button[aria-expanded="false"]')).toHaveLength(1);
      expect($collapsed('ul button[aria-expanded="false"]').attr("aria-controls")).toBeUndefined();
      expect($collapsed.root().text()).not.toContain("测试条件与口径摘要");

      const $expanded = load(
        renderToStaticMarkup(
          createElement(BenchmarkTable, {
            kind,
            groups: groupRows([row], "none"),
            groupBy: "none",
            showRank: false,
            sort: { key: "pass_rate", dir: "desc" },
            onSort: () => {},
            locale: "zh",
            initialOpenDetails: [row.key],
          }),
        ),
      );
      // Desktop: data row + detail row; data-sb-match-row remains 1 on desktop + 1 on mobile
      expect($expanded("tbody tr")).toHaveLength(2);
      expect($expanded("tbody tr[data-sb-match-row]")).toHaveLength(1);
      const desktopBtn = $expanded('tbody button[aria-expanded="true"]');
      const mobileBtn = $expanded('ul button[aria-expanded="true"]');
      expect(desktopBtn).toHaveLength(1);
      expect(mobileBtn).toHaveLength(1);

      const desktopId = desktopBtn.attr("aria-controls");
      const mobileId = mobileBtn.attr("aria-controls");
      expect(desktopId).toBeTruthy();
      expect(mobileId).toBeTruthy();
      expect(desktopId).not.toBe(mobileId);

      const desktopDetailRow = $expanded(`tr[id="${desktopId}"]`);
      expect(desktopDetailRow).toHaveLength(1);
      expect(desktopDetailRow.find("td").attr("colspan")).toBe("8");
      expect(desktopDetailRow.text()).toContain("测试条件与口径摘要");
      expect(desktopDetailRow.text()).toContain("指令遵循");

      const mobileDetailBox = $expanded(`div[id="${mobileId}"]`);
      expect(mobileDetailBox).toHaveLength(1);
      expect(mobileDetailBox.text()).toContain("测试条件与口径摘要");
      expect(mobileDetailBox.text()).toContain("结构化输出");
    }
  });

  it("links to the localized InferYard project details page from InferYardGuide", () => {
    const $en = load(renderToStaticMarkup(createElement(InferYardGuide, { locale: "en" })));
    const enLink = $en('a[href="/tools/inferyard"]').not("details a");
    expect(enLink).toHaveLength(1);
    expect(enLink.text()).toContain("Project details");

    const $zh = load(renderToStaticMarkup(createElement(InferYardGuide, { locale: "zh" })));
    const zhLink = $zh('a[href="/zh/tools/inferyard"]').not("details a");
    expect(zhLink).toHaveLength(1);
    expect(zhLink.text()).toContain("项目详情");
  });
});
