import { describe, expect, it } from "vitest";

import {
  decodeCompareKeys,
  encodeCompareKeys,
  isCompareWinner,
  MAX_COMPARE_ITEMS,
} from "@/modules/community/benchmark-compare";
import {
  buildBenchmarkOverview,
  buildHardwareProfiles,
  buildModelProfile,
} from "@/modules/community/benchmark-entities";
import {
  classifyHardware,
  matchesMemoryBucket,
  parseHardwareSpec,
} from "@/modules/community/benchmark-hardware-taxonomy";
import { resolveLegacyBenchmarksRedirect } from "@/modules/community/benchmark-legacy-redirect";
import { computeParetoFrontier } from "@/modules/community/benchmark-pareto";
import { filterQualityFloorRows } from "@/modules/community/benchmark-quality-floor";
import {
  defaultTrackViewState,
  parseTrackViewState,
  serializeTrackViewState,
} from "@/modules/community/benchmark-track-url";
import {
  BENCHMARK_TRACK_SPECS,
  isSmokeSuite,
  SCORED_TRACK_SLUGS,
  trackForSuite,
} from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  lookupRowByKey,
  selectTrackEntries,
} from "@/modules/community/benchmark-unified";

import { aggregate, official, submission } from "./benchmark-test-fixtures";

describe("track registry, hardware taxonomy, and unified leaderboard engine", () => {
  it("maps suites cleanly to tracks and isolates zh-smoke from scored tracks", () => {
    expect(trackForSuite("zh-core")).toBe("core");
    expect(trackForSuite("zh-vision")).toBe("vision");
    expect(trackForSuite("zh-os-ops")).toBe("os-ops");
    expect(trackForSuite("agent-interaction")).toBe("agent");
    expect(trackForSuite("zh-svg-pelican")).toBe("pelican");
    expect(trackForSuite("zh-smoke")).toBeNull();
    expect(isSmokeSuite("zh-smoke")).toBe(true);
    expect(SCORED_TRACK_SLUGS).toEqual(["core", "vision", "os-ops", "agent"]);
    expect(BENCHMARK_TRACK_SPECS.vision.subScoreKeys).toHaveLength(5);
  });

  it("classifies hardware vendors, memory budgets, and structured hardware_spec overrides", () => {
    const mac = classifyHardware("apple-m5-pro-64gb", "Apple M5 Pro 64GB");
    expect(mac).toMatchObject({ vendor: "apple", accelerator: "unified", ramGb: 64, budgetGb: 64 });

    const rtx = classifyHardware("rtx-4060-laptop-8gb", "RTX 4060 Laptop 8GB + 16GB RAM");
    expect(rtx).toMatchObject({ vendor: "nvidia", accelerator: "gpu", vramGb: 8, ramGb: 16, budgetGb: 8 });
    expect(matchesMemoryBucket(rtx, 2 * 1024 ** 3, 7 * 1024 ** 3, "le8")).toBe(true);
    expect(matchesMemoryBucket(rtx, 2 * 1024 ** 3, 12 * 1024 ** 3, "le8")).toBe(false);

    const spec = parseHardwareSpec({
      vendor: "nvidia",
      accelerator: "gpu",
      chip_family: "RTX 5090",
      ram_gb: 64,
      vram_gb: 32,
    });
    expect(spec).toEqual({
      vendor: "nvidia",
      accelerator: "gpu",
      chip_family: "RTX 5090",
      ram_gb: 64,
      vram_gb: 32,
    });
    const classifiedSpec = classifyHardware("custom-box", "Custom Box", spec);
    expect(classifiedSpec.budgetGb).toBe(32);
    expect(classifiedSpec.chipFamily).toBe("RTX 5090");

    const rtxHostRam = classifyHardware(
      "nvidia-geforce-rtx-4090-intel-core-i9-14900k-64gb",
      "NVIDIA GeForce RTX 4090 · Intel Core i9-14900K · 64GB",
    );
    expect(rtxHostRam).toMatchObject({ vendor: "nvidia", accelerator: "gpu", ramGb: 64, vramGb: null });

    const rx = classifyHardware("rx-7900-xtx-ryzen-7-64gb", "RX 7900 XTX · Ryzen 7 · 64GB");
    expect(rx).toMatchObject({ vendor: "amd", accelerator: "gpu", ramGb: 64, vramGb: null });

    const arc = classifyHardware("arc-a770-16gb-vram-32gb-ram", "Arc A770 16GB VRAM + 32GB RAM");
    expect(arc).toMatchObject({ vendor: "intel", accelerator: "gpu", vramGb: 16, ramGb: 32 });

    const strixHalo = classifyHardware(
      "amd-radeon-8060s-graphics-amd-ryzen-ai-max-395-128gb",
      "AMD Radeon 8060S Graphics · AMD Ryzen AI Max+ 395 · 128GB",
    );
    expect(strixHalo).toMatchObject({ vendor: "amd", accelerator: "unified", ramGb: 128, vramGb: null });
  });

  it("merges official baselines and community medians, excludes zh-smoke, and ranks both capability and hardware modes", () => {
    const offCore = official({
      id: "o1",
      artifact_id: "qwen3-32b",
      model_title: "Qwen3-32B",
      suite: "zh-core",
      hardware_label: "Apple M5 Pro 64GB",
      engine: "mlx-lm",
      backend: "metal",
      reasoning_mode: "on",
      pass_rate: 0.96,
      speed_tps: 46.8,
    });
    const offCoreAltEngine = official({
      id: "o2",
      artifact_id: "qwen3-32b",
      model_title: "Qwen3-32B",
      suite: "zh-core",
      hardware_label: "Apple M5 Pro 64GB",
      engine: "llama-cpp",
      backend: "metal",
      reasoning_mode: "on",
      pass_rate: 0.95,
      speed_tps: 34.0,
    });
    const commSameBucket = aggregate({
      artifact_id: "qwen3-32b",
      hardware_class: "apple-m5-pro-64gb",
      engine: "mlx-lm",
      backend: "metal",
      suite: "zh-core",
      reasoning_mode: "on",
      median_pass_rate: 0.955,
      median_tps: 45.2,
      sample_count: 5,
      contributor_count: 4,
    });
    const commVision = aggregate({
      artifact_id: "qwen25-vl-32b",
      hardware_class: "rtx-4090-24gb",
      engine: "llama-cpp",
      backend: "cuda",
      suite: "zh-vision",
      reasoning_mode: "off",
      median_pass_rate: 0.91,
      median_tps: 58.0,
      median_category_pass_rates: {
        vision_ocr: 0.95,
        vision_chart: 0.9,
        vision_struct: 0.88,
        vision_spatial: 0.85,
        vision_dev_multi: 0.92,
      },
      sample_count: 3,
      contributor_count: 3,
    });
    const smokeSub = submission({ id: 901, suite: "zh-smoke", artifact_id: "smoke-model" });
    const coreSub = submission({ id: 902, suite: "zh-core", artifact_id: "qwen3-32b" });

    const dataset = buildUnifiedDataset({
      official: [offCore, offCoreAltEngine],
      aggregates: [commSameBucket, commVision],
      submissions: [smokeSub, coreSub],
      artifactMeta: {},
    });

    expect(dataset.unifiedByTrack.core).toHaveLength(2);
    const mergedLead = dataset.unifiedByTrack.core.find((r) => r.engine === "mlx-lm");
    expect(mergedLead?.provenance).toBe("official");
    expect(mergedLead?.companionCommunity?.sampleCount).toBe(5);
    const shadowedCommKey = dataset.communityByTrack.core[0]?.key ?? null;
    expect(shadowedCommKey).toBeTruthy();
    expect(lookupRowByKey(dataset, shadowedCommKey)?.provenance).toBe("community");
    expect(dataset.unifiedByTrack.vision).toHaveLength(1);
    expect(dataset.submissions).toHaveLength(1);
    expect(dataset.smokeSubmissions).toHaveLength(1);

    const cap = selectTrackEntries(dataset, "core", defaultTrackViewState("core"));
    expect(cap.isCapabilityMode).toBe(true);
    expect(cap.entries).toHaveLength(1);
    expect(cap.entries[0]?.rank).toBe(1);
    expect(cap.entries[0]?.otherConfigs).toHaveLength(1);

    const arena = selectTrackEntries(dataset, "core", {
      ...defaultTrackViewState("core"),
      hardware: "apple-m5-pro-64gb",
    });
    expect(arena.isCapabilityMode).toBe(false);
    expect(arena.entries).toHaveLength(2);
    expect(arena.entries[0]?.rank).toBe(1);
    expect(arena.entries[1]?.rank).toBe(2);

    const hwProfiles = buildHardwareProfiles(dataset);
    const macProfile = hwProfiles.find((p) => p.key === "apple-m5-pro-64gb");
    expect(macProfile?.engineShowdown).toHaveLength(2);
    expect(macProfile?.engineShowdown[0]?.engine).toBe("mlx-lm");
    expect(macProfile?.engineShowdown[0]?.isFastest).toBe(true);

    const modelProfile = buildModelProfile(dataset, "qwen3-32b");
    expect(modelProfile?.tracks.core).toHaveLength(2);

    const overview = buildBenchmarkOverview(dataset);
    expect(overview.podiums).toHaveLength(4);
    expect(overview.podiums.find((p) => p.track === "vision")?.topRows).toHaveLength(1);
  });

  it("computes Pareto frontiers for both higher-is-better speed and lower-is-better warm TTFT", () => {
    const res = computeParetoFrontier(
      [
        { id: "a", label: "A", x: 30, y: 95, weight: 10, payload: "a" },
        { id: "b", label: "B", x: 60, y: 90, weight: 10, payload: "b" },
        { id: "c", label: "C", x: 40, y: 88, weight: 10, payload: "c" },
        { id: "d", label: "D", x: 100, y: 85, weight: 10, payload: "d" },
      ],
      { xDirection: "higher", yDirection: "higher" },
    );
    expect(res.frontier.map((p) => p.id)).toEqual(["a", "b", "d"]);

    const warm = computeParetoFrontier(
      [
        { id: "fast", label: "Fast", x: 200, y: 90, weight: null, payload: "fast" },
        { id: "slow-bad", label: "SlowBad", x: 500, y: 85, weight: null, payload: "slow-bad" },
        { id: "slow-top", label: "SlowTop", x: 400, y: 96, weight: null, payload: "slow-top" },
      ],
      { xDirection: "lower", yDirection: "higher" },
    );
    expect(warm.frontier.map((p) => p.id)).toEqual(["fast", "slow-top"]);
  });

  it("maps legacy /benchmarks URLs to track routes without breaking plain overview entry", () => {
    expect(resolveLegacyBenchmarksRedirect("", "", "zh")).toBeNull();
    expect(resolveLegacyBenchmarksRedirect("suite=zh-os-ops&tab=aggregates&hw=apple-m5", "", "zh")).toBe(
      "/zh/benchmarks/os-ops?hw=apple-m5&source=community",
    );
    expect(resolveLegacyBenchmarksRedirect("suite=zh-vision", "", "en")).toBe("/benchmarks/vision");
    expect(resolveLegacyBenchmarksRedirect("", "#submissions", "en")).toBe("/benchmarks/submissions");
    expect(resolveLegacyBenchmarksRedirect("", "#tab=submissions", "en")).toBe(
      "/benchmarks/submissions",
    );
    expect(resolveLegacyBenchmarksRedirect("tab=official&hw=rtx-4090", "", "en")).toBe(
      "/benchmarks/core?hw=rtx-4090&source=official",
    );
  });

  it("enforces the quality floor strictly even when fewer than two qualified rows exist", () => {
    const ds = buildUnifiedDataset({
      official: [
        official({ id: "high-1", artifact_id: "m-high", pass_rate: 0.9, speed_tps: 45 }),
        official({ id: "low-1", artifact_id: "m-low", pass_rate: 0.2, speed_tps: 180 }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const floored = filterQualityFloorRows(ds.unifiedByTrack.core);
    expect(floored.applied).toBe(true);
    expect(floored.hiddenCount).toBe(1);
    expect(floored.rows.map((r) => r.artifactId)).toEqual(["m-high"]);
  });

  it("round-trips per-track URL state and compare key codecs safely", () => {
    const parsed = parseTrackViewState(
      "vision",
      "source=community&mem=le24&view=matrix&sort=vision_ocr&dir=desc",
    );
    expect(parsed.source).toBe("community");
    expect(parsed.memoryBucket).toBe("le24");
    expect(parsed.view).toBe("matrix");
    expect(parsed.sort).toBe("vision_ocr");
    expect(serializeTrackViewState("vision", parsed)).toBe(
      "source=community&mem=le24&view=matrix&sort=vision_ocr",
    );

    const encoded = encodeCompareKeys(["a:1", "b:2", "c:3", "d:4", "e:5"]);
    expect(decodeCompareKeys(encoded)).toHaveLength(MAX_COMPARE_ITEMS);

    const ds = buildUnifiedDataset({
      official: [
        official({ id: "cmp1", pass_rate: 0.9, speed_tps: 80 }),
        official({ id: "cmp2", pass_rate: 0.95, speed_tps: 40 }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const rows = ds.unifiedByTrack.core;
    expect(isCompareWinner(rows, "official:cmp2", (r) => r.passRate, "max")).toBe(true);
    expect(isCompareWinner(rows, "official:cmp1", (r) => r.passRate, "max")).toBe(false);
    expect(isCompareWinner(rows, "official:cmp1", (r) => r.speed, "max")).toBe(true);
    expect(isCompareWinner(rows, "official:cmp2", (r) => r.speed, "max")).toBe(false);
  });

  it("preserves alternate community aggregate variants when an official row matches only one bucket variant", () => {
    const off = official({
      id: "off-v3",
      artifact_id: "qwen3-32b",
      hardware_label: "Apple M5 Pro 64GB",
      engine: "mlx-lm",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "on",
      speed_metric: "decode_tps",
      pass_rate: 0.96,
      speed_tps: 46.8,
    });
    const commExact = aggregate({
      artifact_id: "qwen3-32b",
      hardware_class: "apple-m5-pro-64gb",
      engine: "mlx-lm",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "on",
      speed_metric: "decode_tps",
      sample_count: 5,
    });
    const commAltBundle = aggregate({
      artifact_id: "qwen3-32b",
      hardware_class: "apple-m5-pro-64gb",
      engine: "mlx-lm",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.0.0",
      scorer_version: "phase2.v2",
      reasoning_mode: "on",
      speed_metric: "output_tps",
      sample_count: 3,
    });

    const ds = buildUnifiedDataset({
      official: [off],
      aggregates: [commExact, commAltBundle],
      submissions: [],
      artifactMeta: {},
    });

    expect(ds.unifiedByTrack.core).toHaveLength(2);
    const officialUnified = ds.unifiedByTrack.core.find((r) => r.provenance === "official");
    const altCommunity = ds.unifiedByTrack.core.find((r) => r.provenance === "community");
    expect(officialUnified?.companionCommunity?.sampleCount).toBe(5);
    expect(altCommunity?.bundleVersion).toBe("3.0.0");
    expect(altCommunity?.speedMetric).toBe("output_tps");
    expect(altCommunity?.sampleCount).toBe(3);
  });
});
