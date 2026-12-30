import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

const mockUseBenchmarkData = vi.fn();
const mockCompareKeys = vi.fn<() => string[]>(() => []);

vi.mock("@/components/site/use-benchmark-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-data")>();
  return {
    ...actual,
    useBenchmarkData: (...args: unknown[]) => mockUseBenchmarkData(...args),
  };
});

vi.mock("@/components/site/use-benchmark-compare", () => ({
  useBenchmarkCompare: () => ({
    keys: mockCompareKeys(),
    toggle: () => {},
    remove: () => {},
    clear: () => {},
    has: () => false,
  }),
}));

import { BenchmarkCard } from "@/components/admin/views/benchmark-card";
import { HardwareBlock } from "@/components/site/benchmarks-cells";
import { BenchmarksCompareView } from "@/components/site/benchmarks-compare-view";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import { BenchmarksHardwareRuns } from "@/components/site/benchmarks-hardware-runs";
import { BenchmarksMatrixView } from "@/components/site/benchmarks-matrix-view";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { BenchmarksModelRuns } from "@/components/site/benchmarks-model-runs";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarksSubmissionsList } from "@/components/site/benchmarks-submissions-list";
import { BenchmarksTrackTable } from "@/components/site/benchmarks-track-table";
import { CleanEnvCell } from "@/components/site/benchmarks-track-table-cells";
import type { AdminBenchmarkRow } from "@/modules/admin/client-types";
import { buildHardwareIndex, submissionToRow } from "@/modules/community/benchmark-rows";
import { defaultTrackViewState } from "@/modules/community/benchmark-track-url";
import { buildUnifiedDataset, selectTrackEntries } from "@/modules/community/benchmark-unified";
import { official, submission } from "./benchmark-test-fixtures";

const CJK_RE = /[\u4e00-\u9fff]/;

describe("MemoryOverrideBadge visibility across all leaderboard, detail, compare, and admin views", () => {
  const overrideOfficial = official({
    id: "off-ovr-1",
    artifact_id: "qwen3-32b-ovr",
    model_title: "Qwen3 32B Override",
    suite: "zh-core",
    peak_mem_bytes: 20 * 1024 ** 3,
    launch_config: { context_size: 8192, memory_override: true },
  });
  const normalOfficial = official({
    id: "off-std-1",
    artifact_id: "qwen3-8b-std",
    model_title: "Qwen3 8B Standard",
    suite: "zh-core",
    peak_mem_bytes: 6 * 1024 ** 3,
    launch_config: { context_size: 8192 },
  });
  const overrideVision = official({
    id: "off-vis-ovr",
    artifact_id: "qwen25-vl-ovr",
    model_title: "Qwen2.5 VL Override",
    suite: "zh-vision",
    launch_config: { memory_override: true },
  });
  const overrideSub = submission({
    id: 501,
    artifact_id: "qwen3-32b-ovr",
    launch_config: { context_size: 8192, memory_override: true },
  });
  const normalSub = submission({
    id: 502,
    artifact_id: "qwen3-8b-std",
    launch_config: { context_size: 8192 },
  });

  const dataset = buildUnifiedDataset({
    official: [overrideOfficial, normalOfficial, overrideVision],
    aggregates: [],
    submissions: [overrideSub, normalSub],
    artifactMeta: {},
  });

  it("renders amber badge with dot and bilingual tooltips only when memory_override is true", () => {
    expect(renderToStaticMarkup(createElement(MemoryOverrideBadge, { launchConfig: null }))).toBe("");
    expect(
      renderToStaticMarkup(createElement(MemoryOverrideBadge, { launchConfig: { context_size: 8192 } })),
    ).toBe("");

    const $en = load(
      renderToStaticMarkup(
        createElement(MemoryOverrideBadge, { launchConfig: { memory_override: true }, locale: "en" }),
      ),
    );
    expect($en('[data-memory-override="true"]').text().trim()).toBe("Mem override");
    expect($en('[data-memory-override="true"]').attr("title")).toBe("Memory limit overridden");
    expect(CJK_RE.test($en.html() ?? "")).toBe(false);

    const $zh = load(
      renderToStaticMarkup(
        createElement(MemoryOverrideBadge, { launchConfig: { memory_override: true }, locale: "zh" }),
      ),
    );
    expect($zh('[data-memory-override="true"]').text().trim()).toBe("内存覆写");
    expect($zh('[data-memory-override="true"]').attr("title")).toBe("强制覆盖内存限制运行并提交");
    expect($zh('[data-memory-override="true"]').attr("class")).toContain("text-amber");
  });

  it("renders badge in HardwareBlock, track tables, submissions, hardware/model runs, dossier, row detail, compare, and admin card", () => {
    const ovrRow = dataset.unifiedByTrack.core.find((r) => r.artifactId === "qwen3-32b-ovr")!;
    const stdRow = dataset.unifiedByTrack.core.find((r) => r.artifactId === "qwen3-8b-std")!;

    expect(
      load(renderToStaticMarkup(createElement(HardwareBlock, { row: ovrRow, locale: "zh" })))(
        '[data-memory-override="true"]',
      ).length,
    ).toBe(1);
    expect(
      load(renderToStaticMarkup(createElement(HardwareBlock, { row: stdRow, locale: "zh" })))(
        '[data-memory-override="true"]',
      ).length,
    ).toBe(0);

    const coreEntries = selectTrackEntries(dataset, "core", defaultTrackViewState("core")).entries;
    const ovrEntry = coreEntries.find((e) => e.row.artifactId === "qwen3-32b-ovr")!;
    expect(
      load(renderToStaticMarkup(createElement(CleanEnvCell, { entry: ovrEntry, locale: "en" })))(
        '[data-memory-override="true"]',
      ).length,
    ).toBe(1);

    const $coreTable = load(
      renderToStaticMarkup(
        createElement(BenchmarksTrackTable, {
          track: "core",
          entries: coreEntries,
          sort: { key: "pass_rate", dir: "desc" },
          onSort: () => {},
          activeRunKey: null,
          onSelectEntry: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($coreTable('tbody [data-memory-override="true"]').length).toBe(1);
    expect($coreTable('ul [data-memory-override="true"]').length).toBe(1);

    const visionEntries = selectTrackEntries(dataset, "vision", defaultTrackViewState("vision")).entries;
    const $visionTable = load(
      renderToStaticMarkup(
        createElement(BenchmarksTrackTable, {
          track: "vision",
          entries: visionEntries,
          sort: { key: "pass_rate", dir: "desc" },
          onSort: () => {},
          activeRunKey: null,
          onSelectEntry: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
          locale: "en",
        }),
      ),
    );
    expect($visionTable('tbody [data-memory-override="true"]').length).toBe(1);
    expect($visionTable('ul [data-memory-override="true"]').length).toBe(1);

    const hw = buildHardwareIndex([], [overrideSub, normalSub], []);
    const subRows = [submissionToRow(overrideSub, undefined, hw), submissionToRow(normalSub, undefined, hw)];
    const $subs = load(
      renderToStaticMarkup(
        createElement(BenchmarksSubmissionsList, {
          rows: subRows,
          dimmed: false,
          onBeforeNavigate: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($subs('tbody [data-memory-override="true"]').length).toBe(1);
    expect($subs('ul [data-memory-override="true"]').length).toBe(1);

    const $hwRuns = load(
      renderToStaticMarkup(
        createElement(BenchmarksHardwareRuns, {
          rows: [ovrRow, stdRow],
          sortKey: "pass_rate",
          sortDir: "desc",
          onSort: () => {},
          onToggleDir: () => {},
          page: 1,
          pageSize: 20,
          onPageChange: () => {},
          onPageSizeChange: () => {},
          activeRunKey: null,
          onSelectRun: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($hwRuns('tbody [data-memory-override="true"]').length).toBe(1);
    expect($hwRuns('ul [data-memory-override="true"]').length).toBe(1);

    const $modelRuns = load(
      renderToStaticMarkup(
        createElement(BenchmarksModelRuns, {
          rows: [ovrRow, stdRow],
          sortKey: "pass_rate",
          sortDir: "desc",
          onSort: () => {},
          onToggleDir: () => {},
          page: 1,
          pageSize: 20,
          onPageChange: () => {},
          onPageSizeChange: () => {},
          activeRunKey: null,
          onSelectRun: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($modelRuns('tbody [data-memory-override="true"]').length).toBe(1);
    expect($modelRuns('ul [data-memory-override="true"]').length).toBe(1);

    const $detailZh = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row: ovrRow, kind: "official", mode: "full", locale: "zh" }),
      ),
    );
    expect($detailZh.root().text()).toContain("内存限制");
    expect($detailZh('[data-memory-override="true"]').length).toBe(1);

    const $detailStd = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row: stdRow, kind: "official", mode: "full", locale: "zh" }),
      ),
    );
    expect($detailStd('[data-memory-override="true"]').length).toBe(0);

    const $drawer = load(
      renderToStaticMarkup(
        createElement(BenchmarksDossierDrawer, {
          row: ovrRow,
          onClose: () => {},
          isCompared: false,
          onToggleCompare: () => {},
          locale: "en",
        }),
      ),
    );
    expect($drawer('[data-memory-override="true"]').length).toBeGreaterThanOrEqual(2);
    expect(CJK_RE.test($drawer.html() ?? "")).toBe(false);

    mockUseBenchmarkData.mockReturnValue({
      official: [overrideOfficial, normalOfficial],
      artifactMeta: {},
      securityPolicy: null,
      community: { aggregates: [], submissions: [], aggregateTotal: 0, submissionTotal: 0 },
      status: "ready",
      error: null,
    });
    mockCompareKeys.mockReturnValue([ovrRow.key, stdRow.key]);
    const $compareZh = load(
      renderToStaticMarkup(
        createElement(BenchmarksCompareView, {
          officialBenchmarks: [overrideOfficial, normalOfficial],
          locale: "zh",
        }),
      ),
    );
    expect($compareZh('tr[data-compare-memory-limit="true"]').length).toBe(1);
    expect($compareZh('tr[data-compare-memory-limit="true"] [data-memory-override="true"]').text().trim()).toBe("内存覆写");
    expect($compareZh('tr[data-compare-memory-limit="true"]').text()).toContain("标准");

    const $compareEn = load(
      renderToStaticMarkup(
        createElement(BenchmarksCompareView, {
          officialBenchmarks: [overrideOfficial, normalOfficial],
          locale: "en",
        }),
      ),
    );
    expect($compareEn('tr[data-compare-memory-limit="true"] [data-memory-override="true"]').text().trim()).toBe("Mem override");
    expect($compareEn('tr[data-compare-memory-limit="true"]').text()).toContain("Standard");
    expect(CJK_RE.test($compareEn.html() ?? "")).toBe(false);

    mockCompareKeys.mockReturnValue([stdRow.key]);
    const $compareStd = load(
      renderToStaticMarkup(
        createElement(BenchmarksCompareView, {
          officialBenchmarks: [overrideOfficial, normalOfficial],
          locale: "zh",
        }),
      ),
    );
    expect($compareStd('tr[data-compare-memory-limit="true"]').length).toBe(0);

    const adminItem: AdminBenchmarkRow = {
      id: 88,
      user_id: "u-1",
      github_login: "tester",
      trust_level: "standard",
      artifact_id: "qwen3-32b-ovr",
      binding_confidence: "catalog_matched",
      engine: "llama-cpp",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off",
      speed_metric: "decode_tps",
      speed_tps: 38.2,
      passed: 54,
      total: 60,
      pass_rate: 0.9,
      hardware_label: "Apple M4 Pro 24GB",
      hardware_class: "apple-m4-pro-24gb",
      visibility: "public",
      note: "",
      status: "pending",
      reject_reason: null,
      reviewed_at: null,
      created_at: "2026-12-28T00:00:00Z",
      launch_config: { memory_override: true },
    };
    const $adminOvr = load(
      renderToStaticMarkup(createElement(BenchmarkCard, { item: adminItem, onMutated: async () => {} })),
    );
    expect($adminOvr('[data-memory-override="true"]').text().trim()).toBe("内存覆写");
    expect($adminOvr('[data-memory-override="true"]').attr("class")).toContain("text-amber");

    const $adminStd = load(
      renderToStaticMarkup(
        createElement(BenchmarkCard, {
          item: { ...adminItem, launch_config: null },
          onMutated: async () => {},
        }),
      ),
    );
    expect($adminStd('[data-memory-override="true"]').length).toBe(0);

    const matrixScore = { instruction: { passed: 18, total: 20, passRate: 0.9 } };
    const $matrix = load(
      renderToStaticMarkup(
        createElement(BenchmarksMatrixView, {
          track: "core",
          entries: [
            { row: { ...ovrRow, categoryScores: matrixScore }, rank: 1, otherConfigs: [], hardwareCount: 1 },
            { row: { ...stdRow, categoryScores: matrixScore }, rank: 2, otherConfigs: [], hardwareCount: 1 },
          ],
          onSelectEntry: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($matrix('tbody tr [data-memory-override="true"]').length).toBe(1);
    expect($matrix('ul li [data-memory-override="true"]').length).toBe(1);
  });
});
