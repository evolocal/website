import { load, type CheerioAPI } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mockInitialModelId = "";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (
        mockInitialModelId &&
        typeof initial === "object" &&
        initial !== null &&
        "artifactId" in initial &&
        (initial as { artifactId: unknown }).artifactId === ""
      ) {
        return actual.useState({ ...initial, artifactId: mockInitialModelId });
      }
      return actual.useState(initial);
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

const mockUseBenchmarkData = vi.fn();
const mockCompareKeys = vi.fn<() => string[]>(() => []);

vi.mock("@/components/site/use-benchmark-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-data")>();
  return { ...actual, useBenchmarkData: (...args: unknown[]) => mockUseBenchmarkData(...args) };
});

vi.mock("@/components/site/use-benchmark-compare", () => ({
  useBenchmarkCompare: () => ({
    keys: mockCompareKeys(),
    toggle: () => {},
    remove: () => {},
    clear: () => {},
    has: (key: string) => mockCompareKeys().includes(key),
    canAdd: true,
  }),
}));

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksCompareView } from "@/components/site/benchmarks-compare-view";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import {
  DualLogoNodePin,
  FrontierDotPin,
  FrontierInspectorBar,
  resolveNodeBrand,
} from "@/components/site/benchmarks-frontier-nodes";
import { BenchmarksHardwareView } from "@/components/site/benchmarks-hardware-view";
import { BenchmarksMatrixView } from "@/components/site/benchmarks-matrix-view";
import { BenchmarksModelView } from "@/components/site/benchmarks-model-view";
import { BenchmarksOverviewView } from "@/components/site/benchmarks-overview";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarksSubmissionsView } from "@/components/site/benchmarks-submissions-view";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
import { SubmissionCard } from "@/components/site/my-submission-card";
import { GalleryCard } from "@/components/site/pelican-gallery-card";
import {
  AGENT_INTERACTION_SUITE,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import { buildHardwareIndex, modelLabel, officialToRow } from "@/modules/community/benchmark-rows";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import { defaultTrackViewState } from "@/modules/community/benchmark-track-url";
import { buildUnifiedDataset, selectTrackEntries } from "@/modules/community/benchmark-unified";
import type {
  MyBenchmarkSubmission,
  PublicBenchmarkSvg,
} from "@/modules/community/contracts";

import { official, submission } from "./benchmark-test-fixtures";

const CJK_RE = /[\u4e00-\u9fff]/;
const HW = "Apple M5 Pro 64GB";
const GIB = 1024 ** 3;
const ALL_ENGINES = ["mlx-lm", "llama-cpp", "omlx", "strata", "vllm", "splash", "strata-poly", "ninfer"] as const;

const score = (passed: number, total: number) => ({ passed, total, pass_rate: passed / total });
const CORE_SCORES = {
  instruction: score(19, 20), extraction: score(19, 20), qa: score(20, 20),
  math: score(19, 20), classification: score(19, 20), structured: score(19, 20),
};
const VISION_SCORES = {
  vision_ocr: score(19, 20), vision_chart: score(18, 20), vision_struct: score(18, 20),
  vision_spatial: score(17, 20), vision_dev_multi: score(19, 20),
};
const OS_SCORES = { os_windows: score(9, 10), os_linux: score(9, 10), os_macos: score(9, 10) };

function makeAgentMetrics(agentId: string, decodeTps: number): AgentMetricsRecord {
  return {
    agent_id: agentId, agent_version: "0.4.2", protocol_mode: "native_chat", scenario_id: "repo-fix-200k",
    context_tier: 204800, actual_context_min_tokens: 131072, actual_context_median_tokens: 163840,
    actual_context_max_tokens: 196608, sweet_spot_reached: true, cold_prefill_tps: 490.0, cold_ttft_s: 24.5,
    prefill_source: "engine", warm_ttft_p50_ms: 780, warm_ttft_p95_ms: 1320, incremental_prefill_tps: 1040.0,
    cache_hit_rate: 0.93, agent_prefix_stability: 0.97, decode_tps_median: decodeTps, decode_curve: [],
    primary_turns: 14, total_tool_calls: 22, valid_tool_call_rate: 0.95, protocol_errors: 0,
    compaction_count: 1, completion_status: "completed", wall_time_s: 150.0, model_time_s: 128.0, agent_overhead_s: 22.0,
  };
}

function makeRun(
  id: string, artifactId: string, title: string, suite: string, engine: string,
  passRate: number, speedTps: number, extra: Parameters<typeof official>[0] = {},
) {
  return official({
    id, artifact_id: artifactId, model_title: title, suite, hardware_label: HW, engine,
    backend: engine === "vllm" ? "cuda" : "metal", context_size: 8192,
    pass_rate: passRate, speed_tps: speedTps, decode_tps: speedTps, ...extra,
  });
}

const SAMPLE_OFFICIAL = [
  makeRun("off-core-mlx", "qwen3-32b", "Qwen3-32B", "zh-core", "mlx-lm", 0.96, 52.0, {
    peak_gpu_mem_bytes: 18 * GIB,
    category_scores: CORE_SCORES,
    launch_config: { tuning: { source: "splash_auto", answer_class: "exact", gain_pct: 11.5, base_tps: 46.6, tuned_tps: 52.0 } },
  }),
  makeRun("off-core-llama", "qwen3-32b", "Qwen3-32B", "zh-core", "llama-cpp", 0.95, 38.0, { peak_gpu_mem_bytes: 19 * GIB, category_scores: CORE_SCORES }),
  makeRun("off-core-omlx", "qwen3-32b", "Qwen3-32B", "zh-core", "omlx", 0.945, 45.0, { peak_gpu_mem_bytes: 18 * GIB, category_scores: CORE_SCORES }),
  makeRun("off-core-strata", "qwen3-32b", "Qwen3-32B", "zh-core", "strata", 0.955, 41.5, { peak_gpu_mem_bytes: 18 * GIB, category_scores: CORE_SCORES }),
  makeRun("off-core-gemma", "gemma3-27b", "Gemma-3-27B", "zh-core", "omlx", 0.94, 49.0, { peak_gpu_mem_bytes: 15 * GIB, category_scores: CORE_SCORES }),
  makeRun("off-core-ds", "deepseek-r1-14b", "DeepSeek-R1-14B", "zh-core", "strata", 0.93, 64.0, { peak_gpu_mem_bytes: 9 * GIB, category_scores: CORE_SCORES }),
  makeRun("off-core-llama3", "llama3-8b", "Llama-3-8B", "zh-core", "llama-cpp", 0.92, 47.0, { peak_gpu_mem_bytes: 6 * GIB, category_scores: CORE_SCORES }),
  makeRun("off-vis-vllm", "qwen3-32b", "Qwen3-32B", "zh-vision", "vllm", 0.91, 34.0, { category_scores: VISION_SCORES }),
  makeRun("off-vis-omlx", "qwen25-vl-32b", "Qwen2.5-VL-32B", "zh-vision", "omlx", 0.92, 36.0, { category_scores: VISION_SCORES }),
  makeRun("off-vis-ninfer", "internvl-8b", "InternVL-8B", "zh-vision", "ninfer", 0.88, 29.0, { category_scores: VISION_SCORES }),
  makeRun("off-os-splash", "qwen3-32b", "Qwen3-32B", "zh-os-ops", "splash", 0.9, 43.0, {
    category_scores: OS_SCORES,
    launch_config: { tuning: { source: "splash_auto", answer_class: "exact", gain_pct: 8.2, base_tps: 39.7, tuned_tps: 43.0 } },
  }),
  makeRun("off-os-strata", "mistral-ops-24b", "Mistral-Ops-24B", "zh-os-ops", "strata", 0.89, 39.5, { category_scores: OS_SCORES }),
  makeRun("off-agent-poly", "qwen3-32b", "Qwen3-32B", AGENT_INTERACTION_SUITE, "strata-poly", 0.91, 41.2, {
    agent_id: "dima",
    agent_metrics: makeAgentMetrics("dima", 41.2),
  }),
  makeRun("off-agent-ninfer", "coder-agent-32b", "Coder-Agent-32B", AGENT_INTERACTION_SUITE, "ninfer", 0.87, 35.5, {
    agent_id: "pi",
    agent_metrics: makeAgentMetrics("pi", 35.5),
  }),
];

const SAMPLE_SUBMISSIONS = [
  submission({ id: 101, suite: "zh-core", artifact_id: "qwen3-32b", engine: "vllm", backend: "cuda", hardware_label: HW, submitter_login: "alice", verified_at: "2026-11-10T00:00:00Z" }),
  submission({ id: 102, suite: "zh-vision", artifact_id: "qwen25-vl-32b", engine: "omlx", backend: "metal", hardware_label: HW, submitter_login: "bob", verified_at: "2026-11-09T00:00:00Z" }),
  submission({ id: 103, suite: "zh-os-ops", artifact_id: "mistral-ops-24b", engine: "strata", backend: "metal", hardware_label: HW, submitter_login: "carol", verified_at: "2026-11-08T00:00:00Z" }),
  submission({ id: 104, suite: AGENT_INTERACTION_SUITE, artifact_id: "coder-agent-32b", engine: "ninfer", backend: "metal", hardware_label: HW, submitter_login: "dave", verified_at: "2026-11-07T00:00:00Z" }),
  submission({ id: 105, suite: "zh-smoke", artifact_id: "smoke-only", engine: "llama-cpp", backend: "metal", hardware_label: HW, submitter_login: "bot", verified_at: "2026-11-06T00:00:00Z" }),
];

const MONO_SRC: Record<string, string> = {
  "mlx-lm": "/images/engines/mlx.svg",
  "llama-cpp": "/images/orgs/llamacpp.svg",
  omlx: "/images/engines/omlx.svg",
};

const COLOR_SRC: Record<string, string> = {
  splash: "/images/engines/splash.svg",
  vllm: "/images/engines/vllm-color.svg",
  "strata-poly": "/images/orgs/polystrata-color.svg",
};

function assertEngineVariants($: CheerioAPI, engines: readonly string[]) {
  for (const engine of engines) {
    const el = $(`.engine-logo[data-engine-logo="${engine}"]`).first();
    expect(el.length, `expected .engine-logo for ${engine}`).toBe(1);
    if (engine === "strata") {
      expect(el.attr("data-mono")).toBe("false");
      expect(el.find('img.engine-logo__img--light[src="/images/engines/strata-light.svg"]').length).toBe(1);
      expect(el.find('img.engine-logo__img--dark[src="/images/engines/strata-dark.svg"]').length).toBe(1);
    } else if (engine === "ninfer") {
      expect(el.attr("data-fallback")).toBe("true");
      expect(el.find("img").length).toBe(0);
      expect(el.find("svg").length).toBe(1);
    } else if (MONO_SRC[engine]) {
      expect(el.attr("data-mono")).toBe("true");
      if (engine === "mlx-lm") expect(el.attr("data-wide")).toBe("true");
      expect(el.find(`img.engine-logo__img[src="${MONO_SRC[engine]}"]`).length).toBe(1);
    } else if (COLOR_SRC[engine]) {
      expect(el.attr("data-mono")).toBe("false");
      expect(el.find(`img.engine-logo__img[src="${COLOR_SRC[engine]}"]`).length).toBe(1);
    }
  }
}

describe("benchmarks engine logos SSR UI integration", () => {
  const dataset = buildUnifiedDataset({
    official: SAMPLE_OFFICIAL,
    aggregates: [],
    submissions: SAMPLE_SUBMISSIONS,
    artifactMeta: {},
  });

  beforeEach(() => {
    mockInitialModelId = "";
    mockCompareKeys.mockReturnValue([]);
    mockUseBenchmarkData.mockReturnValue({
      official: SAMPLE_OFFICIAL,
      artifactMeta: {},
      securityPolicy: null,
      community: { aggregates: [], submissions: SAMPLE_SUBMISSIONS, aggregateTotal: 0, submissionTotal: SAMPLE_SUBMISSIONS.length },
      status: "ready",
      error: null,
    });
  });

  afterEach(() => {
    mockInitialModelId = "";
  });

  it("renders engine logos across BenchmarksOverviewView sections in zh and en without CJK leak", () => {
    for (const locale of ["zh", "en"] as const) {
      const html = renderToStaticMarkup(
        createElement(BenchmarksOverviewView, { officialBenchmarks: SAMPLE_OFFICIAL, locale }),
      );
      if (locale === "en") expect(CJK_RE.test(html)).toBe(false);
      const $ = load(html);
      expect($('[data-top-pick-active] .engine-logo').length).toBeGreaterThanOrEqual(3);
      expect($("div.lg\\:col-span-7 .engine-logo").length).toBeGreaterThanOrEqual(2);
      for (const track of ["core", "vision", "os-ops", "agent"] as const) {
        expect($(`[data-overview-track="${track}"] ol .engine-logo`).length).toBeGreaterThanOrEqual(1);
      }
      expect($('a[class*="grid-cols-[116px_minmax(0,1fr)_96px]"] .engine-logo').length).toBe(4);
      expect($("a:has([data-tuning-gain]) .engine-logo").length).toBeGreaterThanOrEqual(2);
      expect($("ul li .engine-logo").length).toBeGreaterThanOrEqual(4);
      assertEngineVariants($, ALL_ENGINES);
    }
  });

  it("renders engine logos in desktop rows and mobile cards across all 4 BenchmarksTrackWorkspace tracks", () => {
    const expectations: ReadonlyArray<readonly [ScoredTrackSlug, readonly string[]]> = [
      ["core", ["mlx-lm", "omlx", "strata", "llama-cpp"]],
      ["vision", ["vllm", "omlx", "ninfer"]],
      ["os-ops", ["splash", "strata"]],
      ["agent", ["strata-poly", "ninfer"]],
    ];

    for (const [track, expectedEngines] of expectations) {
      const $zh = load(
        renderToStaticMarkup(
          createElement(BenchmarksTrackWorkspace, { track, officialBenchmarks: SAMPLE_OFFICIAL, locale: "zh" }),
        ),
      );
      const desktopRows = $zh("table tbody tr[data-track-row]");
      const mobileCards = $zh("ul li[data-track-row]");
      expect(desktopRows.length, `${track} desktop rows`).toBeGreaterThanOrEqual(expectedEngines.length);
      expect(mobileCards.length, `${track} mobile cards`).toBe(desktopRows.length);
      desktopRows.each((_, tr) => {
        expect($zh(tr).find(".engine-logo").length, `${track} desktop row logo`).toBeGreaterThanOrEqual(1);
      });
      mobileCards.each((_, li) => {
        expect($zh(li).find(".engine-logo").length, `${track} mobile card logo`).toBeGreaterThanOrEqual(1);
      });
      assertEngineVariants($zh, expectedEngines);

      const enHtml = renderToStaticMarkup(
        createElement(BenchmarksTrackWorkspace, { track, officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
      );
      expect(CJK_RE.test(enHtml), `${track} EN CJK leak`).toBe(false);
    }
  });

  it("renders engine logos in BenchmarksMatrixView, BenchmarksDossierDrawer, BenchmarkRowDetail, FrontierHoverCard, and FrontierInspectorBar", () => {
    const { entries } = selectTrackEntries(dataset, "core", defaultTrackViewState("core"));
    const matrixHtml = renderToStaticMarkup(
      createElement(BenchmarksMatrixView, { track: "core", entries, onSelectEntry: () => {}, locale: "en" }),
    );
    expect(CJK_RE.test(matrixHtml)).toBe(false);
    const $matrix = load(matrixHtml);
    expect($matrix("table tbody tr[data-track-row] .engine-logo").length).toBe(entries.length);
    expect($matrix("ul li[data-track-row] .engine-logo").length).toBe(entries.length);
    assertEngineVariants($matrix, ["mlx-lm", "omlx", "strata", "llama-cpp"]);

    const strataRow = dataset.unifiedByTrack.core.find((r) => r.engine === "strata")!;
    const llamaRow = dataset.unifiedByTrack.core.find((r) => r.engine === "llama-cpp")!;
    const splashRow = dataset.unifiedByTrack["os-ops"].find((r) => r.engine === "splash")!;
    const ninferRow = dataset.unifiedByTrack.agent.find((r) => r.engine === "ninfer")!;
    const polyRow = dataset.unifiedByTrack.agent.find((r) => r.engine === "strata-poly")!;

    const drawerHtml = renderToStaticMarkup(
      createElement(BenchmarksDossierDrawer, {
        row: strataRow, otherConfigs: [llamaRow, splashRow, ninferRow],
        onClose: () => {}, isCompared: false, onToggleCompare: () => {}, locale: "en",
      }),
    );
    expect(CJK_RE.test(drawerHtml)).toBe(false);
    const $drawer = load(drawerHtml);
    expect($drawer('.engine-logo[data-engine-logo="strata"]').length).toBeGreaterThanOrEqual(2);
    expect($drawer("ul li button .engine-logo").length).toBe(3);
    assertEngineVariants($drawer, ["strata", "llama-cpp", "splash", "ninfer"]);

    const $detail = load(
      renderToStaticMarkup(createElement(BenchmarkRowDetail, { row: strataRow, kind: "official", mode: "full", locale: "en" })),
    );
    expect($detail('dd .engine-logo[data-engine-logo="strata"]').length).toBe(1);
    expect($detail("dd").text()).toContain("strata / metal");
    assertEngineVariants($detail, ["strata"]);

    const $hoverLogo = load(
      renderToStaticMarkup(
        createElement(DualLogoNodePin, {
          item: {
            id: strataRow.key, label: "Qwen3-32B", x: 41.5, y: 95.5, leftPct: 40, topPct: 24,
            row: strataRow, brand: resolveNodeBrand(strataRow), isFrontier: true, isCallout: true, calloutPlacement: "below",
          },
          isHovered: true, dimCallout: false, locale: "en", onActivate: () => {}, onDeactivate: () => {},
        }),
      ),
    );
    expect($hoverLogo('[data-frontier-hover-card="true"] .engine-logo[data-engine-logo="strata"]').length).toBe(1);
    assertEngineVariants($hoverLogo, ["strata"]);

    const $hoverDot = load(
      renderToStaticMarkup(
        createElement(FrontierDotPin, {
          item: {
            id: ninferRow.key, label: "Coder-Agent-32B", x: 35.5, y: 87.0, leftPct: 30, topPct: 60,
            row: ninferRow, brand: resolveNodeBrand(ninferRow), isFrontier: false,
          },
          isHovered: true, dimmed: false, locale: "en", onActivate: () => {}, onDeactivate: () => {},
        }),
      ),
    );
    expect($hoverDot('[data-frontier-hover-card="true"] .engine-logo[data-engine-logo="ninfer"]').length).toBe(1);
    assertEngineVariants($hoverDot, ["ninfer"]);

    const $inspector = load(
      renderToStaticMarkup(
        createElement(FrontierInspectorBar, {
          row: polyRow, brand: resolveNodeBrand(polyRow), passPct: 91.0, speedTps: 41.2, locale: "en",
        }),
      ),
    );
    assertEngineVariants($inspector, ["strata-poly"]);
  });

  it("renders engine logos in BenchmarksHardwareView, BenchmarksModelView, BenchmarksCompareView, BenchmarksCompareTray, and BenchmarksSubmissionsView", () => {
    const hwHtml = renderToStaticMarkup(
      createElement(BenchmarksHardwareView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    expect(CJK_RE.test(hwHtml)).toBe(false);
    const $hw = load(hwHtml);
    expect($hw('[data-engine-showdown="true"] .engine-logo').length).toBe(4);
    expect($hw("dl .engine-logo").length).toBe(3);
    expect($hw("table tbody tr .engine-logo").length).toBeGreaterThanOrEqual(8);
    expect($hw("ul li .engine-logo").length).toBeGreaterThanOrEqual(8);
    assertEngineVariants($hw, ALL_ENGINES);

    mockInitialModelId = "qwen3-32b";
    const modelHtml = renderToStaticMarkup(
      createElement(BenchmarksModelView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    mockInitialModelId = "";
    expect(CJK_RE.test(modelHtml)).toBe(false);
    const $model = load(modelHtml);
    expect($model("header + section .engine-logo").length).toBe(4);
    expect($model("table tbody tr .engine-logo").length).toBe(7);
    expect($model("ul li .engine-logo").length).toBe(7);
    assertEngineVariants($model, ["mlx-lm", "llama-cpp", "omlx", "strata", "vllm", "splash", "strata-poly"]);

    const compareRows = [
      dataset.unifiedByTrack.core.find((r) => r.engine === "strata")!,
      dataset.unifiedByTrack.vision.find((r) => r.engine === "vllm")!,
      dataset.unifiedByTrack.vision.find((r) => r.engine === "omlx")!,
      dataset.unifiedByTrack.agent.find((r) => r.engine === "ninfer")!,
    ];
    mockCompareKeys.mockReturnValue(compareRows.map((r) => r.key));
    const compareHtml = renderToStaticMarkup(
      createElement(BenchmarksCompareView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    expect(CJK_RE.test(compareHtml)).toBe(false);
    const $compare = load(compareHtml);
    expect($compare('[data-compare-table="true"] tbody .engine-logo').length).toBe(4);
    assertEngineVariants($compare, ["strata", "vllm", "omlx", "ninfer"]);

    const $tray = load(
      renderToStaticMarkup(createElement(BenchmarksCompareTray, { rowsByKey: dataset.rowsByKey, locale: "en" })),
    );
    const trayChips = $tray('[data-compare-tray="true"] span.max-w-72');
    expect(trayChips.length).toBe(4);
    trayChips.each((idx, chip) => {
      const children = $tray(chip).children();
      expect(children.eq(0).text().trim()).toBe(modelLabel(compareRows[idx]!));
      expect(children.eq(1).text().trim()).toBe("·");
      expect(children.eq(2).find(`.engine-logo[data-engine-logo="${compareRows[idx]!.engine}"]`).length).toBe(1);
      expect(children.eq(2).text().trim()).toBe(compareRows[idx]!.engine);
    });
    assertEngineVariants($tray, ["strata", "vllm", "omlx", "ninfer"]);

    const subHtml = renderToStaticMarkup(
      createElement(BenchmarksSubmissionsView, { officialBenchmarks: SAMPLE_OFFICIAL, locale: "en" }),
    );
    expect(CJK_RE.test(subHtml)).toBe(false);
    const $sub = load(subHtml);
    expect($sub("table tbody tr[data-submission-row] .engine-logo").length).toBe(4);
    expect($sub("ul li[data-submission-row] .engine-logo").length).toBe(4);
    assertEngineVariants($sub, ["vllm", "omlx", "strata", "ninfer"]);
  });

  it("renders engine logos in GalleryCard, BenchmarkTable (HardwareBlock + engine GroupHeading), and SubmissionCard", () => {
    for (const [idx, engine] of (["strata", "splash", "omlx", "ninfer"] as const).entries()) {
      const svgRow: PublicBenchmarkSvg = {
        submission_id: 200 + idx, case_id: "pelican-bike", artifact_id: `pelican-${engine}`,
        hardware_label: HW, hardware_class: "apple-m5-pro-64g", engine, backend: "metal",
        bundle_version: "3.1.0", reasoning_mode: "off", speed_metric: "decode_tps", speed_tps: 42.5,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
        submitter_login: "artist", submitter_avatar_url: null, verified_at: "2026-11-10T00:00:00Z",
      };
      const html = renderToStaticMarkup(
        createElement(GalleryCard, { row: svgRow, virtualize: false, locale: "en", onOpen: () => {}, onBeforeNavigate: () => {} }),
      );
      expect(CJK_RE.test(html)).toBe(false);
      const $card = load(html);
      expect($card(`article[data-artwork-key="${svgRow.submission_id}:pelican-bike"] .engine-logo`).length).toBe(1);
      assertEngineVariants($card, [engine]);
    }

    const tableEntries = [
      SAMPLE_OFFICIAL[0]!, SAMPLE_OFFICIAL[1]!, SAMPLE_OFFICIAL[3]!,
      SAMPLE_OFFICIAL[7]!, SAMPLE_OFFICIAL[10]!, SAMPLE_OFFICIAL[12]!, SAMPLE_OFFICIAL[13]!,
    ];
    const hwIdx = buildHardwareIndex(tableEntries, [], []);
    const tableRows = tableEntries.map((entry) => officialToRow(entry, hwIdx));
    const engineGroups = groupRows(tableRows, "engine");
    const tableHtml = renderToStaticMarkup(
      createElement(BenchmarkTable, {
        kind: "official", groups: engineGroups, groupBy: "engine", showRank: false,
        sort: { key: "pass_rate", dir: "desc" }, onSort: () => {}, locale: "en",
      }),
    );
    expect(CJK_RE.test(tableHtml)).toBe(false);
    const $table = load(tableHtml);
    expect($table("table tbody .engine-logo.h-4").length).toBe(engineGroups.length);
    expect($table('table tbody .engine-logo.h-4.w-6[data-engine-logo="mlx-lm"][data-wide="true"]').length).toBe(1);
    expect($table("table tbody .engine-logo.h-3\\.5").length).toBe(tableRows.length);
    expect($table('table tbody .engine-logo.h-3\\.5.w-5[data-engine-logo="mlx-lm"][data-wide="true"]').length).toBe(1);
    assertEngineVariants($table, ["mlx-lm", "llama-cpp", "strata", "vllm", "splash", "strata-poly", "ninfer"]);

    for (const engine of ["strata", "ninfer"] as const) {
      const mySub: MyBenchmarkSubmission = {
        id: engine === "strata" ? 301 : 302, artifact_id: "qwen3-32b", engine, backend: "metal",
        suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3", reasoning_mode: "off",
        speed_metric: "decode_tps", speed_tps: 44.0, passed: 95, total: 100, pass_rate: 0.95,
        peak_mem_bytes: null, peak_gpu_mem_bytes: 18 * GIB, decode_tps: 44.0, output_tps: null,
        latency_p50_ms: 120, latency_p95_ms: 210, context_size: 8192, hardware_label: HW,
        hardware_class: "apple-m5-pro-64g", status: "approved", visibility: "public", note: "",
        reject_reason: null, binding_confidence: "catalog_matched", note_updated_at: null, reviewed_at: null, created_at: "2026-11-10T00:00:00Z",
      };
      const cardHtml = renderToStaticMarkup(
        createElement(SubmissionCard, { item: mySub, onUpdated: () => {}, onDeleted: () => {}, locale: "en" }),
      );
      expect(CJK_RE.test(cardHtml)).toBe(false);
      assertEngineVariants(load(cardHtml), [engine]);
    }
  });
});
