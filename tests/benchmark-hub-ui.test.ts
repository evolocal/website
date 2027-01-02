import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

const mockUseBenchmarkData = vi.fn();

vi.mock("@/components/site/use-benchmark-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-data")>();
  return {
    ...actual,
    useBenchmarkData: (...args: unknown[]) => mockUseBenchmarkData(...args),
  };
});

import { BenchmarksCompareView } from "@/components/site/benchmarks-compare-view";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import {
  DualLogoNodePin,
  FrontierDotPin,
  resolveNodeBrand,
} from "@/components/site/benchmarks-frontier-nodes";
import { BenchmarksHardwareView } from "@/components/site/benchmarks-hardware-view";
import { BenchmarksMatrixView } from "@/components/site/benchmarks-matrix-view";
import { BenchmarksModelView } from "@/components/site/benchmarks-model-view";
import { BenchmarksOverviewView } from "@/components/site/benchmarks-overview";
import { BenchmarksOverviewFrontier } from "@/components/site/benchmarks-overview-frontier";
import { BenchmarksParetoChart } from "@/components/site/benchmarks-pareto-chart";
import { BenchmarksSubmissionsView } from "@/components/site/benchmarks-submissions-view";
import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
import { selectParetoRecommendations } from "@/modules/community/benchmark-recommendations";
import { defaultTrackViewState } from "@/modules/community/benchmark-track-url";
import { buildUnifiedDataset, selectTrackEntries } from "@/modules/community/benchmark-unified";

import { aggregate, official, submission } from "./benchmark-test-fixtures";

const CJK_RE = /[\u4e00-\u9fff]/;

const SAMPLE_OFFICIAL = [
  official({
    id: "off-core-1",
    artifact_id: "qwen3-32b",
    model_title: "Qwen3-32B",
    suite: "zh-core",
    hardware_label: "Apple M5 Pro 64GB",
    engine: "mlx-lm",
    backend: "metal",
    pass_rate: 0.96,
    speed_tps: 46.8,
    category_scores: {
      instruction: { passed: 19, total: 20, pass_rate: 0.95 },
      extraction: { passed: 19, total: 20, pass_rate: 0.95 },
      qa: { passed: 20, total: 20, pass_rate: 1.0 },
      math: { passed: 19, total: 20, pass_rate: 0.95 },
      classification: { passed: 19, total: 20, pass_rate: 0.95 },
      structured: { passed: 19, total: 20, pass_rate: 0.95 },
    },
  }),
  official({
    id: "off-core-2",
    artifact_id: "qwen3-32b",
    model_title: "Qwen3-32B",
    suite: "zh-core",
    hardware_label: "Apple M5 Pro 64GB",
    engine: "llama-cpp",
    backend: "metal",
    pass_rate: 0.95,
    speed_tps: 34.0,
  }),
  official({
    id: "off-vision-1",
    artifact_id: "qwen25-vl-32b",
    model_title: "Qwen2.5-VL-32B",
    suite: "zh-vision",
    hardware_label: "Apple M5 Pro 64GB",
    engine: "mlx-lm",
    backend: "metal",
    pass_rate: 0.91,
    speed_tps: 32.0,
    category_scores: {
      vision_ocr: { passed: 19, total: 20, pass_rate: 0.95 },
      vision_chart: { passed: 18, total: 20, pass_rate: 0.9 },
      vision_struct: { passed: 18, total: 20, pass_rate: 0.9 },
      vision_spatial: { passed: 17, total: 20, pass_rate: 0.85 },
      vision_dev_multi: { passed: 19, total: 20, pass_rate: 0.95 },
    },
  }),
  official({
    id: "off-os-1",
    artifact_id: "qwen3-32b",
    model_title: "Qwen3-32B",
    suite: "zh-os-ops",
    hardware_label: "Apple M5 Pro 64GB",
    engine: "mlx-lm",
    backend: "metal",
    pass_rate: 0.9,
    speed_tps: 44.0,
    category_scores: {
      os_windows: { passed: 9, total: 10, pass_rate: 0.9 },
      os_linux: { passed: 9, total: 10, pass_rate: 0.9 },
      os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
    },
  }),
];

const SAMPLE_SUBMISSIONS = [
  submission({ id: 1, suite: "zh-core", artifact_id: "qwen3-32b", submitter_login: "alice" }),
  submission({ id: 2, suite: "zh-smoke", artifact_id: "smoke-only-model", submitter_login: "bot" }),
];

describe("redesigned benchmark hub, track workspaces, and decision views SSR", () => {
  beforeEach(() => {
    mockUseBenchmarkData.mockReturnValue({
      official: SAMPLE_OFFICIAL,
      artifactMeta: {},
      securityPolicy: null,
      community: {
        aggregates: [aggregate({ suite: "zh-core", artifact_id: "qwen3-32b" })],
        submissions: SAMPLE_SUBMISSIONS,
        aggregateTotal: 1,
        submissionTotal: 2,
      },
      status: "ready",
      error: null,
    });
  });

  it("renders the bilingual overview hub with 5 track plates and zero CJK leak in EN", () => {
    const zhHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    const $zh = load(zhHtml);
    expect($zh('[data-benchmarks-track-nav="true"]').length).toBe(1);
    for (const text of ["中文指令可靠性", "代理指标", "预测真实工作负载", "中文视觉与多模态", "跨平台系统运维", "长上下文 Agent 交互", "鹈鹕画廊"]) {
      expect(zhHtml).toContain(text);
    }

    const enHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    for (const text of ["Chinese Instruction Reliability", "Proxy for Chinese instruction reliability", "Predicts:", "Chinese Vision &amp; Multimodal"]) {
      expect(enHtml).toContain(text);
    }
    expect(CJK_RE.test(enHtml)).toBe(false);
  });

  it("renders dedicated vision 5-column leaderboard and track KPI strips", () => {
    const html = renderToStaticMarkup(
      createElement(BenchmarksTrackWorkspace, {
        track: "vision",
        officialBenchmarks: SAMPLE_OFFICIAL,
        locale: "zh",
      }),
    );
    const $ = load(html);
    expect($('[data-track-kpi-strip="vision"]').length).toBe(1);
    expect(html).toContain("文档识图");
    expect(html).toContain("图表解析");
    expect(html).toContain("结构理解");
    expect(html).toContain("空间推理");
    expect(html).toContain("开发多图");
    expect(html).toContain("Qwen2.5-VL-32B");
  });

  it("renders Pareto SVG frontier plot and sub-score category matrix cleanly", () => {
    const dataset = buildUnifiedDataset({
      official: SAMPLE_OFFICIAL,
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const { entries } = selectTrackEntries(dataset, "core", defaultTrackViewState("core"));

    const paretoHtml = renderToStaticMarkup(
      createElement(BenchmarksParetoChart, {
        track: "core",
        entries,
        onSelectEntry: () => {},
        locale: "zh",
      }),
    );
    expect(paretoHtml).toContain("<svg");
    expect(paretoHtml).toContain("Qwen3-32B");

    const matrixHtml = renderToStaticMarkup(
      createElement(BenchmarksMatrixView, {
        track: "core",
        entries,
        onSelectEntry: () => {},
        locale: "zh",
      }),
    );
    expect(matrixHtml).toContain("指令遵循");
    expect(matrixHtml).toContain("95.0%");
  });

  it("renders hardware matrix with engine showdown, model dossier, compare view, and smoke-filtered submissions", () => {
    const hwHtml = renderToStaticMarkup(
      createElement(BenchmarksHardwareView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(hwHtml).toContain('data-engine-showdown="true"');
    expect(hwHtml).toContain("mlx-lm");
    expect(hwHtml).toContain("llama-cpp");

    const modelHtml = renderToStaticMarkup(
      createElement(BenchmarksModelView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(modelHtml).toContain("Qwen3-32B");

    const compareHtml = renderToStaticMarkup(
      createElement(BenchmarksCompareView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(compareHtml).toContain("候选配置并排对比");

    const subHtml = renderToStaticMarkup(
      createElement(BenchmarksSubmissionsView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(subHtml).toContain("@alice");
    expect(subHtml).not.toContain("smoke-only-model");
  });

  it("surfaces community load errors on submissions and hub views while keeping official rows visible", () => {
    mockUseBenchmarkData.mockReturnValue({
      official: SAMPLE_OFFICIAL,
      artifactMeta: {},
      securityPolicy: null,
      community: {
        aggregates: [],
        submissions: [],
        aggregateTotal: 0,
        submissionTotal: 0,
      },
      status: "error",
      error: "network timeout",
    });

    const subErrorHtml = renderToStaticMarkup(
      createElement(BenchmarksSubmissionsView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(subErrorHtml).toContain('data-community-load-error="true"');
    expect(subErrorHtml).toContain("network timeout");

    const overviewErrorHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(overviewErrorHtml).toContain('data-community-load-error="true"');
    expect(overviewErrorHtml).toContain("Qwen3-32B");
  });

  it("excludes low-score runs from Pareto chart even when only one qualified run exists", () => {
    const ds = buildUnifiedDataset({
      official: [
        official({ id: "p-hi", artifact_id: "m-hi", model_title: "GoodModel", pass_rate: 0.9, speed_tps: 40 }),
        official({ id: "p-lo", artifact_id: "m-lo", model_title: "BadSmokeModel", pass_rate: 0.2, speed_tps: 180 }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const { entries } = selectTrackEntries(ds, "core", defaultTrackViewState("core"));
    const html = renderToStaticMarkup(
      createElement(BenchmarksParetoChart, {
        track: "core",
        entries,
        onSelectEntry: () => {},
        locale: "en",
      }),
    );
    expect(html).toContain("GoodModel");
    expect(html).not.toContain("BadSmokeModel");
  });

  it("renders magnified hovered logo state and floating info card for both featured logos and dot pins", () => {
    const ds = buildUnifiedDataset({
      official: SAMPLE_OFFICIAL,
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const row = ds.unifiedByTrack.core[0]!;
    const brand = resolveNodeBrand(row);
    const baseItem = {
      id: row.key,
      label: "Qwen3-32B",
      x: 46.8,
      y: 96.0,
      leftPct: 40,
      topPct: 24,
      row,
      brand,
    };

    const hoveredLogoHtml = renderToStaticMarkup(
      createElement(DualLogoNodePin, {
        item: { ...baseItem, isFrontier: true, isCallout: true, calloutPlacement: "below" },
        isHovered: true,
        dimCallout: false,
        locale: "en",
        onActivate: () => {},
        onDeactivate: () => {},
      }),
    );
    expect(hoveredLogoHtml).toContain("frontier-coin--hovered");
    expect(hoveredLogoHtml).toContain('data-frontier-hover-card="true"');
    expect(hoveredLogoHtml).toContain("Qwen3-32B");
    expect(hoveredLogoHtml).toContain("96.0%");
    expect(hoveredLogoHtml).toContain("46.8 tok/s");
    expect(hoveredLogoHtml).toContain("mlx-lm");
    expect(hoveredLogoHtml).toContain("Apple M5 Pro 64GB");
    expect(CJK_RE.test(hoveredLogoHtml)).toBe(false);

    const idleDotHtml = renderToStaticMarkup(
      createElement(FrontierDotPin, {
        item: { ...baseItem, isFrontier: false },
        isHovered: false,
        dimmed: false,
        locale: "zh",
        onActivate: () => {},
        onDeactivate: () => {},
      }),
    );
    expect(idleDotHtml).toContain("frontier-dot-core");
    expect(idleDotHtml).not.toContain('data-frontier-hover-card="true"');

    const hoveredDotHtml = renderToStaticMarkup(
      createElement(FrontierDotPin, {
        item: { ...baseItem, isFrontier: false },
        isHovered: true,
        dimmed: false,
        locale: "zh",
        onActivate: () => {},
        onDeactivate: () => {},
      }),
    );
    expect(hoveredDotHtml).toContain("frontier-coin--hovered");
    expect(hoveredDotHtml).toContain("frontier-coin--pop");
    expect(hoveredDotHtml).toContain('data-frontier-hover-card="true"');
  });

  it("renders logo coins for every Pareto frontier point even when adjacent frontier points are close", () => {
    const ds = buildUnifiedDataset({
      official: [
        official({
          id: "f1",
          artifact_id: "muse-30b",
          model_title: "Muse-Glimmer-1.5-30B",
          pass_rate: 1.0,
          speed_tps: 100,
        }),
        official({
          id: "f2",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4-35B-A3B",
          pass_rate: 0.992,
          speed_tps: 212,
        }),
        official({
          id: "f3",
          artifact_id: "gemma-fast",
          model_title: "Gemma-3-12B",
          pass_rate: 0.984,
          speed_tps: 224,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const html = renderToStaticMarkup(
      createElement(BenchmarksOverviewFrontier, {
        activeLensLabel: "全部设备",
        filteredPool: ds.unifiedByTrack.core,
        hiddenLowCount: 0,
        stats: {
          bestPass: ds.unifiedByTrack.core[0] ?? null,
          bestSpeed: ds.unifiedByTrack.core[2] ?? null,
          bestTuning: null,
          modelCount: 3,
        },
        locale: "zh",
      }),
    );
    const $ = load(html);
    expect($('[data-frontier-optimal="true"]').length).toBe(3);
    expect(html).toContain("frontier-coin--md");
  });

  it("selects 3D Pareto frontier balancing pass rate, speed, and memory footprint while enforcing quality floor", () => {
    const giB = 1024 ** 3;
    const ds = buildUnifiedDataset({
      official: [
        official({
          id: "slow-heavy",
          artifact_id: "slow-heavy",
          model_title: "SlowHeavy-70B",
          pass_rate: 0.99,
          speed_tps: 12,
          peak_gpu_mem_bytes: 64 * giB,
        }),
        official({
          id: "fast-balanced",
          artifact_id: "fast-balanced",
          model_title: "FastBalanced-30B",
          pass_rate: 0.992,
          speed_tps: 210,
          peak_gpu_mem_bytes: 18 * giB,
        }),
        official({
          id: "light-sweet",
          artifact_id: "light-sweet",
          model_title: "LightSweet-8B",
          pass_rate: 0.96,
          speed_tps: 145,
          peak_gpu_mem_bytes: 6 * giB,
        }),
        official({
          id: "low-pass-tiny",
          artifact_id: "low-pass-tiny",
          model_title: "LowPassTiny-1B",
          pass_rate: 0.72,
          speed_tps: 260,
          peak_gpu_mem_bytes: 2 * giB,
        }),
        official({
          id: "missing-mem",
          artifact_id: "missing-mem",
          model_title: "MissingMem-14B",
          pass_rate: 0.96,
          speed_tps: 145,
          peak_mem_bytes: null,
          peak_gpu_mem_bytes: null,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });

    const result = selectParetoRecommendations(ds.unifiedByTrack.core);
    expect(result.qualityFloor).toBe(0.7);
    expect(result.belowFloorCount).toBe(0);
    expect(result.frontier.map((item) => item.row.artifactId)).toEqual(["fast-balanced", "light-sweet", "low-pass-tiny"]);
    expect(result.frontier[0]?.roles).toContain("best_quality");
    expect(result.frontier[2]?.roles).toEqual(expect.arrayContaining(["fastest", "lowest_memory"]));
    const strict = selectParetoRecommendations(ds.unifiedByTrack.core, { minPassRate: 0.95 });
    expect(strict.belowFloorCount).toBe(1);
    expect(strict.frontier.map((item) => item.row.artifactId)).toEqual(["fast-balanced", "light-sweet"]);

    const zhHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
    );
    expect(zhHtml).toContain('data-picks-criteria="true"');
    expect(zhHtml).toContain("通过率 ≥ 70% · 质量↑ × 速度↑ × 内存↓ 非支配解");
    expect(zhHtml).toContain('data-pareto-pick="true"');

    const enHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    expect(enHtml).toContain("Pass ≥ 70% · Non-dominated across Quality↑ · Speed↑ · Memory↓");
    expect(CJK_RE.test(enHtml)).toBe(false);
  });

  it("keeps track nav overflow-safe and aligns quantization and tuning gain badges in core rows", () => {
    const tunedRow = official({
      id: "off-core-tuned", artifact_id: "qwen4-35b-a3b", model_title: "Qwen4-35B-A3B",
      quantization: "UD-IQ4_XS", suite: "zh-core", pass_rate: 0.983, speed_tps: 231.1,
      launch_config: { tuning: { source: "splash_auto", answer_class: "exact", gain_pct: 5.6, base_tps: 198.8, tuned_tps: 209.9 } },
    });
    mockUseBenchmarkData.mockReturnValue({
      official: [tunedRow], artifactMeta: {}, securityPolicy: null,
      community: { aggregates: [], submissions: [], aggregateTotal: 0, submissionTotal: 0 },
      status: "ready", error: null,
    });
    const $ = load(renderToStaticMarkup(createElement(BenchmarksTrackWorkspace, { track: "core", officialBenchmarks: [tunedRow], locale: "zh" })));
    expect($('.overflow-x-auto [data-benchmarks-track-nav="true"]').length).toBe(1);
    expect($('[data-benchmarks-track-nav="true"] [aria-current="page"] span.bottom-0').length).toBe(1);
    expect($('[data-benchmarks-track-nav="true"] [aria-current="page"] span.-bottom-px').length).toBe(0);
    const gainBadge = $('tr[data-track-row] [data-tuning-gain="exact"]');
    expect((gainBadge.attr("class") ?? "").split(/\s+/)).toEqual(expect.arrayContaining(["h-5", "min-w-[56px]", "justify-center"]));
    expect(gainBadge.find(".optical-trim").text().trim()).toBe("+5.6%");
    expect(gainBadge.prev("span").text()).toContain("198.8 → 209.9");
    const quantBadge = $('tr[data-track-row] [data-quant-badge="true"]');
    expect((quantBadge.attr("class") ?? "").split(/\s+/)).toEqual(expect.arrayContaining(["inline-flex", "h-5", "items-center"]));
    expect(quantBadge.find(".optical-trim").text().trim()).toBe("UD-IQ4_XS");
    const ds = buildUnifiedDataset({ official: [tunedRow], aggregates: [], submissions: [], artifactMeta: {} });
    const $modal = load(renderToStaticMarkup(createElement(BenchmarksDossierDrawer, { row: ds.unifiedByTrack.core[0] ?? null, onClose: () => {}, isCompared: false, onToggleCompare: () => {}, locale: "zh" })));
    const dialogClasses = ($modal('dialog[data-run-dossier-drawer="true"]').attr("class") ?? "").split(/\s+/);
    expect(dialogClasses).toEqual(expect.arrayContaining(["open:flex", "open:items-center", "open:justify-center"]));
    expect(dialogClasses).not.toContain("justify-end");
  });
});
