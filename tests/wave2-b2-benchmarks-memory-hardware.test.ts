import { load } from "cheerio";
import * as fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hwNavState = vi.hoisted(() => ({
  search: "",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(hwNavState.search),
}));

const mockUseBenchmarkData = vi.fn();

vi.mock("@/components/site/use-benchmark-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-data")>();
  return {
    ...actual,
    useBenchmarkData: (...args: unknown[]) => mockUseBenchmarkData(...args),
  };
});

import { BenchmarksHardwareView } from "@/components/site/benchmarks-hardware-view";
import { BenchmarksOverviewHero } from "@/components/site/benchmarks-overview-hero";
import { buildHardwareProfiles } from "@/modules/community/benchmark-entities";
import {
  classifyHardware,
  effectiveModelFootprintGb,
  HARDWARE_ACCELERATORS,
  HARDWARE_VENDORS,
  matchesHardwareBudgetBucket,
  matchesMemoryBucket,
  memoryBucketCeilingGb,
  parseHardwareSpec,
  type HardwareMemoryBucket,
} from "@/modules/community/benchmark-hardware-taxonomy";
import {
  filterHardwareProfiles,
  hasActiveHardwareFilters,
  parseHardwareViewState,
  serializeHardwareViewState,
} from "@/modules/community/benchmark-hardware-view-state";
import { computeLaunchHardwareHint, recommendMemoryTierGb } from "@/modules/community/benchmark-memory-hint";
import { buildUnifiedDataset } from "@/modules/community/benchmark-unified";

import { official } from "./benchmark-test-fixtures";

const GIB = 1024 ** 3;
const FINITE_BUCKETS: readonly HardwareMemoryBucket[] = ["le8", "le16", "le24", "le48", "le64"];

describe("Wave 2 B2: memory bucket headroom alignment with recommendMemoryTierGb", () => {
  it("excludes 14.5 GiB unified from le16 while admitting 12 GiB to le16 and 5.5 GiB to le8", () => {
    const mac = classifyHardware("apple-m4-max-64gb", "Apple M4 Max 64GB");

    expect(effectiveModelFootprintGb(14.5 * GIB, null, mac.accelerator)).toBeCloseTo(14.5, 4);
    expect(recommendMemoryTierGb(14.5 * GIB, "unified")).toBe(24);
    expect(matchesMemoryBucket(mac, 14.5 * GIB, null, "le16")).toBe(false);
    expect(matchesMemoryBucket(mac, 14.5 * GIB, null, "le24")).toBe(true);

    expect(recommendMemoryTierGb(12 * GIB, "unified")).toBe(16);
    expect(matchesMemoryBucket(mac, 12 * GIB, null, "le8")).toBe(false);
    expect(matchesMemoryBucket(mac, 12 * GIB, null, "le16")).toBe(true);

    expect(recommendMemoryTierGb(5.5 * GIB, "unified")).toBe(8);
    expect(matchesMemoryBucket(mac, 5.5 * GIB, null, "le8")).toBe(true);

    expect(matchesMemoryBucket(mac, 6.2 * GIB, null, "le8")).toBe(false);
    expect(matchesMemoryBucket(mac, 6.2 * GIB, null, "le16")).toBe(true);

    expect(matchesMemoryBucket(mac, 20 * GIB, null, "le24")).toBe(false);
    expect(matchesMemoryBucket(mac, 20 * GIB, null, "le48")).toBe(true);
  });

  it("uses 0.90 headroom for discrete VRAM and 0.75 for GPU RAM-only fallback", () => {
    const rtx = classifyHardware("nvidia-rtx-4090-24gb", "NVIDIA RTX 4090 24GB");

    expect(recommendMemoryTierGb(21.6 * GIB, "vram")).toBe(24);
    expect(matchesMemoryBucket(rtx, 2 * GIB, 21.6 * GIB, "le24")).toBe(true);
    expect(matchesMemoryBucket(rtx, 2 * GIB, 22 * GIB, "le24")).toBe(false);
    expect(matchesMemoryBucket(rtx, 2 * GIB, 22 * GIB, "le48")).toBe(true);

    expect(
      computeLaunchHardwareHint({
        hardwareKey: rtx.key,
        hardwareLabel: rtx.label,
        peakMemBytes: 6.5 * GIB,
        peakGpuMemBytes: null,
      }).recommendedGb,
    ).toBe(16);
    expect(matchesMemoryBucket(rtx, 6.5 * GIB, null, "le8")).toBe(false);
    expect(matchesMemoryBucket(rtx, 6.5 * GIB, null, "le16")).toBe(true);
  });

  it("guarantees recommendMemoryTierGb never exceeds memoryBucketCeilingGb whenever a measured finite bucket matches", () => {
    const arbBytes = fc.option(
      fc.double({ min: 0.25, max: 128, noNaN: true, noDefaultInfinity: true }).map((g) => Math.round(g * GIB)),
      { nil: null },
    );

    fc.assert(
      fc.property(
        fc.constantFrom(...HARDWARE_VENDORS),
        fc.constantFrom(...HARDWARE_ACCELERATORS),
        arbBytes,
        arbBytes,
        fc.constantFrom(...FINITE_BUCKETS),
        (vendor, accelerator, ramBytes, vramBytes, bucket) => {
          const spec = parseHardwareSpec({ vendor, accelerator });
          const hw = classifyHardware("prop-hw", "Prop Box", spec);
          if (!matchesMemoryBucket(hw, ramBytes, vramBytes, bucket)) return;
          const hint = computeLaunchHardwareHint({
            hardwareKey: hw.key,
            hardwareLabel: hw.label,
            hardwareSpec: spec,
            peakMemBytes: ramBytes,
            peakGpuMemBytes: vramBytes,
          });
          if (hint.recommendedGb === null) return;
          const ceiling = memoryBucketCeilingGb(bucket)!;
          expect(hint.recommendedGb).toBeLessThanOrEqual(ceiling);
        },
      ),
      { numRuns: 250 },
    );
  });
});

describe("Wave 2 B2: > 64 GB hero bucket and /benchmarks/hardware search/memory filters", () => {
  const SAMPLE_ENTRIES = [
    official({
      id: "hw-mac-64",
      artifact_id: "qwen3-32b",
      model_title: "Qwen3-32B",
      hardware_label: "Apple M5 Pro 64GB",
      pass_rate: 0.95,
      speed_tps: 48,
    }),
    official({
      id: "hw-mac-128",
      artifact_id: "qwen3-72b",
      model_title: "Qwen3-72B",
      hardware_label: "Apple M4 Max 128GB",
      pass_rate: 0.97,
      speed_tps: 35,
    }),
    official({
      id: "hw-rtx-24",
      artifact_id: "qwen3-14b",
      model_title: "Qwen3-14B",
      hardware_label: "NVIDIA RTX 4090 24GB",
      engine: "llama-cpp",
      backend: "cuda",
      pass_rate: 0.92,
      speed_tps: 110,
    }),
  ];

  beforeEach(() => {
    hwNavState.search = "";
    mockUseBenchmarkData.mockReturnValue({
      official: SAMPLE_ENTRIES,
      artifactMeta: {},
      securityPolicy: null,
      community: { aggregates: [], submissions: [], aggregateTotal: 0, submissionTotal: 0 },
      status: "ready",
      error: null,
      retry: vi.fn(),
    });
  });

  it("renders > 64 GB memory bucket button in BenchmarksOverviewHero for EN and ZH", () => {
    const ds = buildUnifiedDataset({
      official: SAMPLE_ENTRIES,
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });

    for (const locale of ["en", "zh"] as const) {
      const $ = load(
        renderToStaticMarkup(
          createElement(BenchmarksOverviewHero, {
            coreRows: ds.unifiedByTrack.core,
            allRows: ds.unifiedByTrack.core,
            topHardware: [],
            locale,
          }),
        ),
      );
      const buttonLabels = $("button")
        .map((_, el) => $(el).text().trim())
        .get();
      expect(buttonLabels).toContain("> 64 GB");
    }
  });

  it("parses, serializes, and filters hardware profiles by q and mem URL parameters", () => {
    const parsed = parseHardwareViewState("vendor=apple&mem=gt64&q=m4%20128");
    expect(parsed).toMatchObject({
      vendor: "apple",
      mem: "gt64",
      query: "m4 128",
    });
    expect(hasActiveHardwareFilters(parsed)).toBe(true);
    const serialized = serializeHardwareViewState(parsed);
    const roundTrip = parseHardwareViewState(serialized);
    expect(roundTrip).toEqual(parsed);

    expect(matchesHardwareBudgetBucket(24, "le24")).toBe(true);
    expect(matchesHardwareBudgetBucket(24, "le16")).toBe(false);
    expect(matchesHardwareBudgetBucket(128, "gt64")).toBe(true);
    expect(matchesHardwareBudgetBucket(64, "gt64")).toBe(false);
    expect(matchesHardwareBudgetBucket(null, "le64")).toBe(false);
    expect(matchesHardwareBudgetBucket(null, "all")).toBe(true);

    const ds = buildUnifiedDataset({
      official: SAMPLE_ENTRIES,
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const profiles = buildHardwareProfiles(ds, "unified");

    expect(
      filterHardwareProfiles(profiles, { vendor: "all", mem: "gt64", query: "" }).map((p) => p.label),
    ).toEqual(["Apple M4 Max 128GB"]);
    expect(
      filterHardwareProfiles(profiles, { vendor: "all", mem: "le24", query: "" }).map((p) => p.label),
    ).toEqual(["NVIDIA RTX 4090 24GB"]);
    expect(
      filterHardwareProfiles(profiles, { vendor: "all", mem: "all", query: "rtx 4090" }).map((p) => p.label),
    ).toEqual(["NVIDIA RTX 4090 24GB"]);
    expect(
      filterHardwareProfiles(profiles, { vendor: "all", mem: "all", query: "nvidia" }).map((p) => p.label),
    ).toEqual(["NVIDIA RTX 4090 24GB"]);
    expect(
      filterHardwareProfiles(profiles, { vendor: "all", mem: "le8", query: "" }),
    ).toEqual([]);
  });

  it("renders search input, memory filter buttons, and empty state with reset action on /benchmarks/hardware", () => {
    const $en = load(
      renderToStaticMarkup(
        createElement(BenchmarksHardwareView, {
          officialBenchmarks: SAMPLE_ENTRIES,
          locale: "en",
        }),
      ),
    );
    expect($en('input[type="search"]').length).toBe(1);
    const enBtnText = $en("button")
      .map((_, el) => $en(el).text().trim())
      .get();
    expect(enBtnText).toContain("≤ 24 GB");
    expect(enBtnText).toContain("> 64 GB");

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarksHardwareView, {
          officialBenchmarks: SAMPLE_ENTRIES,
          locale: "zh",
        }),
      ),
    );
    expect($zh('input[type="search"]').length).toBe(1);
    expect($zh.text()).toContain("不限内存");

    const $emptyEn = load(
      renderToStaticMarkup(
        createElement(BenchmarksHardwareView, {
          officialBenchmarks: SAMPLE_ENTRIES,
          locale: "en",
          initialQueryString: "q=nonexistent-gpu&mem=le8",
        }),
      ),
    );
    expect($emptyEn.text()).toContain("No hardware profiles match the current search and memory filters.");
    expect(
      $emptyEn("button")
        .map((_, el) => $emptyEn(el).text().trim())
        .get(),
    ).toContain("Reset filters");

    const $emptyZh = load(
      renderToStaticMarkup(
        createElement(BenchmarksHardwareView, {
          officialBenchmarks: SAMPLE_ENTRIES,
          locale: "zh",
          initialQueryString: "q=nonexistent-gpu&mem=le8",
        }),
      ),
    );
    expect($emptyZh.text()).toContain("没有符合当前搜索与内存档位条件的硬件档案。");
    expect(
      $emptyZh("button")
        .map((_, el) => $emptyZh(el).text().trim())
        .get(),
    ).toContain("重置筛选");
  });
});
