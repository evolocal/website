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
import { BenchmarksHardwareView } from "@/components/site/benchmarks-hardware-view";
import { BenchmarksMatrixView } from "@/components/site/benchmarks-matrix-view";
import { BenchmarksModelView } from "@/components/site/benchmarks-model-view";
import { BenchmarksOverviewView } from "@/components/site/benchmarks-overview";
import { BenchmarksParetoChart } from "@/components/site/benchmarks-pareto-chart";
import { BenchmarksSubmissionsView } from "@/components/site/benchmarks-submissions-view";
import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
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
    expect(zhHtml).toContain("中文综合能力");
    expect(zhHtml).toContain("中文视觉与多模态");
    expect(zhHtml).toContain("跨平台系统运维");
    expect(zhHtml).toContain("长上下文 Agent 交互");
    expect(zhHtml).toContain("鹈鹕画廊");

    const enHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    expect(enHtml).toContain("Chinese Core");
    expect(enHtml).toContain("Chinese Vision &amp; Multimodal");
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
});
