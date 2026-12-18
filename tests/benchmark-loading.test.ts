import { createHash } from "node:crypto";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

const mockUseBenchmarkData = vi.fn();
const mockUseBenchmarkUrlState = vi.fn();

vi.mock("@/components/site/use-benchmark-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-data")>();
  return {
    ...actual,
    useBenchmarkData: (...args: unknown[]) => mockUseBenchmarkData(...args),
  };
});

vi.mock("@/components/site/use-benchmark-url-state", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-url-state")>();
  return {
    ...actual,
    useBenchmarkUrlState: (...args: unknown[]) => mockUseBenchmarkUrlState(...args),
  };
});

import { BenchmarksTabs } from "@/components/site/benchmarks-tabs";
import { BenchmarksView } from "@/components/site/benchmarks-view";
import { resolveCommunityStatus, type CommunityStatus } from "@/components/site/use-benchmark-data";
import {
  DEFAULT_VIEW_STATE,
  applyViewStatePatch,
  buildViewStateUrl,
  parseHashTab,
  parseViewState,
  type BenchmarkViewState,
} from "@/modules/community/benchmark-url-state";
import {
  DEFAULT_CATALOG_BUNDLE_URL,
  DEFAULT_CATALOG_META_URL,
  fetchOfficialCatalogData,
  fetchOfficialCatalogIfChanged,
} from "@/modules/community/official-catalog";
import { sha256HexSync } from "@/modules/community/sha256";

import { aggregate, official, submission } from "./benchmark-test-fixtures";

const SAMPLE_BUNDLE = {
  catalog: {
    models: [
      {
        id: "qwen4",
        title: "Qwen4-35B-A3B",
        publisher: "Qwen",
        artifacts: [
          {
            id: "model-qwen4-test",
            quantization: "Q4_K_M",
            publisher: "Unsloth",
            sources: { hf: { repo: "unsloth/Qwen4-35B-A3B-GGUF" } },
          },
        ],
      },
    ],
  },
  evidence: {
    "model-qwen4-test": [
      {
        engine: "llama-cpp",
        backends: ["metal"],
        suite: "zh-core",
        reasoning_mode: "on",
        passed: 115,
        total: 120,
        speed_tps: 54.9,
        hardware_label: "Apple M5 Pro 64GB",
        measured_at: "2026-12-10T10:13:31Z",
      },
    ],
  },
};

describe("official catalog conditional refresh via catalog-meta.json sha256", () => {
  it("computes the exact raw-bytes SHA-256 in fetchOfficialCatalogData across block boundaries", async () => {
    for (const sample of ["", "abc", "x".repeat(55), "x".repeat(56), "x".repeat(64), "中文🚀".repeat(20)]) {
      const bytes = new TextEncoder().encode(sample);
      expect(sha256HexSync(bytes)).toBe(createHash("sha256").update(bytes).digest("hex"));
    }

    const bodyText = JSON.stringify(SAMPLE_BUNDLE, null, 2);
    const expectedSha = createHash("sha256").update(bodyText, "utf8").digest("hex");
    const mockFetch = vi.fn(async () => new Response(bodyText, { status: 200 }));

    const result = await fetchOfficialCatalogData({
      bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(result.benchmarks).toHaveLength(1);
    expect(result.sha256).toBe(expectedSha);
  });

  it("skips downloading catalog.bundle.json when catalog-meta.json sha256 matches inlined data", async () => {
    const sha = "a".repeat(64);
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ sha256: sha.toUpperCase() }), { status: 200 });
    });

    const refreshed = await fetchOfficialCatalogIfChanged({
      knownSha256: sha,
      hasInitialData: true,
      bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
      metaUrl: DEFAULT_CATALOG_META_URL,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(refreshed).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(DEFAULT_CATALOG_META_URL);
    expect(calls[0]?.init?.mode).toBe("cors");
    expect(calls[0]?.init?.credentials).toBe("omit");
    expect(calls[0]?.init?.headers).toBeUndefined();
  });

  it("downloads catalog.bundle.json only when remote sha256 differs from inlined sha256", async () => {
    const urls: string[] = [];
    const mockFetch = vi.fn(async (url: string) => {
      urls.push(url);
      if (url === DEFAULT_CATALOG_META_URL) {
        return new Response(JSON.stringify({ sha256: "b".repeat(64) }), { status: 200 });
      }
      return new Response(JSON.stringify(SAMPLE_BUNDLE), { status: 200 });
    });

    const refreshed = await fetchOfficialCatalogIfChanged({
      knownSha256: "a".repeat(64),
      hasInitialData: true,
      bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
      metaUrl: DEFAULT_CATALOG_META_URL,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(urls).toEqual([DEFAULT_CATALOG_META_URL, DEFAULT_CATALOG_BUNDLE_URL]);
    expect(refreshed?.benchmarks).toHaveLength(1);
    expect(refreshed?.benchmarks[0]?.passed).toBe(115);
  });

  it("keeps inlined data without fetching bundle when catalog-meta.json fails, and fetches bundle directly when initial data is empty", async () => {
    const failMetaUrls: string[] = [];
    const failMetaFetch = vi.fn(async (url: string) => {
      failMetaUrls.push(url);
      return new Response("unavailable", { status: 503 });
    });

    await expect(
      fetchOfficialCatalogIfChanged({
        knownSha256: "a".repeat(64),
        hasInitialData: true,
        bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
        metaUrl: DEFAULT_CATALOG_META_URL,
        fetchImpl: failMetaFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();
    expect(failMetaUrls).toEqual([DEFAULT_CATALOG_META_URL]);

    const emptyInitialUrls: string[] = [];
    const bundleOnlyFetch = vi.fn(async (url: string) => {
      emptyInitialUrls.push(url);
      return new Response(JSON.stringify(SAMPLE_BUNDLE), { status: 200 });
    });

    const loaded = await fetchOfficialCatalogIfChanged({
      knownSha256: "a".repeat(64),
      hasInitialData: false,
      bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
      metaUrl: DEFAULT_CATALOG_META_URL,
      fetchImpl: bundleOnlyFetch as unknown as typeof fetch,
    });
    expect(emptyInitialUrls).toEqual([DEFAULT_CATALOG_BUNDLE_URL]);
    expect(loaded?.benchmarks).toHaveLength(1);
  });
});

describe("lazy community tab status, hash direct-link routing, and tab badges", () => {
  it("resolves lazy community status transitions without loading on default official tab", () => {
    expect(resolveCommunityStatus(false, "idle", false)).toBe("unconfigured");
    expect(resolveCommunityStatus(false, "idle", true)).toBe("unconfigured");
    expect(resolveCommunityStatus(true, "idle", false)).toBe("idle");
    expect(resolveCommunityStatus(true, "idle", true)).toBe("loading");
    expect(resolveCommunityStatus(true, "ready", false)).toBe("ready");
    expect(resolveCommunityStatus(true, "ready", true)).toBe("ready");
    expect(resolveCommunityStatus(true, "error", true)).toBe("error");
  });

  it("supports direct URL query and hash links to community tabs while honoring explicit ?tab=", () => {
    expect(parseHashTab("#aggregates")).toBe("aggregates");
    expect(parseHashTab("#submissions")).toBe("submissions");
    expect(parseHashTab("#benchmarks-panel-aggregates")).toBe("aggregates");
    expect(parseHashTab("#benchmarks-tab-submissions")).toBe("submissions");
    expect(parseHashTab("#top")).toBeNull();

    expect(parseViewState("", "#aggregates")).toEqual({ ...DEFAULT_VIEW_STATE, tab: "aggregates" });
    expect(parseViewState("", "#benchmarks-panel-submissions")).toEqual({
      ...DEFAULT_VIEW_STATE,
      tab: "submissions",
    });
    expect(parseViewState("tab=official", "#aggregates")).toEqual(DEFAULT_VIEW_STATE);
    expect(parseViewState("tab=submissions", "#aggregates")).toEqual({
      ...DEFAULT_VIEW_STATE,
      tab: "submissions",
    });
  });

  it("clears conflicting tab hashes when serializing back to official or another tab while preserving unrelated anchors", () => {
    const fromHash = parseViewState("", "#benchmarks-tab-submissions");
    expect(fromHash.tab).toBe("submissions");

    const backToOfficial = applyViewStatePatch(fromHash, { tab: "official" });
    const officialUrl = buildViewStateUrl("/benchmarks", backToOfficial, "#benchmarks-tab-submissions");
    expect(officialUrl).toBe("/benchmarks");
    const parsedOfficialUrl = new URL(officialUrl, "https://evolocal.dev");
    expect(parseViewState(parsedOfficialUrl.search, parsedOfficialUrl.hash).tab).toBe("official");

    const switchedTab = applyViewStatePatch(parseViewState("", "#aggregates"), { tab: "submissions" });
    const switchedUrl = buildViewStateUrl("/benchmarks", switchedTab, "#aggregates");
    expect(switchedUrl).toBe("/benchmarks?tab=submissions");
    const parsedSwitchedUrl = new URL(switchedUrl, "https://evolocal.dev");
    expect(parseViewState(parsedSwitchedUrl.search, parsedSwitchedUrl.hash).tab).toBe("submissions");

    const sameTabFiltered = applyViewStatePatch(fromHash, { suite: "zh-core" });
    expect(buildViewStateUrl("/benchmarks", sameTabFiltered, "#benchmarks-tab-submissions")).toBe(
      "/benchmarks?tab=submissions&suite=zh-core#benchmarks-tab-submissions",
    );

    const unrelatedAnchor = parseViewState("", "#notes");
    expect(buildViewStateUrl("/benchmarks", applyViewStatePatch(unrelatedAnchor, { tab: "aggregates" }), "#notes")).toBe(
      "/benchmarks?tab=aggregates#notes",
    );
    expect(buildViewStateUrl("/benchmarks", unrelatedAnchor, "#notes")).toBe("/benchmarks#notes");
  });

  it("omits count badges for unloaded or deferred tabs and renders loading ellipsis / counts cleanly", () => {
    const $ = load(
      renderToStaticMarkup(
        createElement(BenchmarksTabs, {
          active: "official",
          onChange: () => {},
          items: [
            { id: "official", label: "Official Baselines", count: 42 },
            { id: "aggregates", label: "Community Medians", count: undefined },
            { id: "submissions", label: "Community Runs", count: null },
          ],
        }),
      ),
    );
    const tabs = $('[role="tab"]');
    expect(tabs.eq(0).text()).toBe("Official Baselines42");
    expect(tabs.eq(0).find("span")).toHaveLength(2);
    expect(tabs.eq(1).text()).toBe("Community Medians");
    expect(tabs.eq(1).find("span")).toHaveLength(1);
    expect(tabs.eq(2).text()).toBe("Community Runs…");
    expect(tabs.eq(2).find("span")).toHaveLength(2);
  });
});

describe("BenchmarksView summary scoping across lazy-loaded, unfiltered, and filtered tabs", () => {
  const officialEntry = official({ id: "o-zh", suite: "zh-core" });
  const sub1 = submission({ id: 101, suite: "zh-core", speed_tps: 30, pass_rate: 0.8 });
  const sub2 = submission({ id: 102, suite: "zh-core", speed_tps: 40, pass_rate: 0.84 });
  const aggBucket = aggregate({ suite: "zh-core", sample_count: 2, contributor_count: 2, median_tps: 35 });

  beforeEach(() => {
    mockUseBenchmarkData.mockReset();
    mockUseBenchmarkUrlState.mockReset();
  });

  function renderViewSummary(params: {
    state: Partial<BenchmarkViewState>;
    status: CommunityStatus;
    withCommunity?: boolean;
    locale?: "zh" | "en";
  }) {
    const viewState: BenchmarkViewState = { ...DEFAULT_VIEW_STATE, ...params.state };
    const withCommunity = params.withCommunity ?? params.status === "ready";
    mockUseBenchmarkUrlState.mockReturnValue({
      state: viewState,
      update: () => {},
      handleQueryString: () => {},
    });
    mockUseBenchmarkData.mockReturnValue({
      official: [officialEntry],
      artifactMeta: {},
      community: withCommunity
        ? {
            aggregates: [aggBucket],
            submissions: [sub1, sub2],
            aggregateTotal: 1,
            submissionTotal: 2,
          }
        : {
            aggregates: [],
            submissions: [],
            aggregateTotal: 0,
            submissionTotal: 0,
          },
      status: params.status,
      error: null,
    });

    const $ = load(
      renderToStaticMarkup(
        createElement(BenchmarksView, {
          officialBenchmarks: [officialEntry],
          locale: params.locale ?? "zh",
        }),
      ),
    );
    const firstStat = $("dl").first().children("div").first();
    return {
      label: firstStat.find("dt").text().trim(),
      value: firstStat.find("dd").text().trim(),
      note: firstStat.find("p").text().trim(),
      fullText: firstStat.text().trim(),
    };
  }

  it("omits unloaded community counts on official initial load and shows cross-source totals once loaded without filters", () => {
    const idleZh = renderViewSummary({ state: { tab: "official" }, status: "idle", locale: "zh" });
    expect(idleZh).toMatchObject({ label: "收录实测", value: "1", note: "官方基线" });
    expect(idleZh.fullText).not.toContain("社区 0");

    const idleEn = renderViewSummary({ state: { tab: "official" }, status: "idle", locale: "en" });
    expect(idleEn).toMatchObject({ label: "Total Runs", value: "1", note: "Official baselines" });
    expect(idleEn.fullText).not.toContain("Community 0");

    for (const tab of ["official", "aggregates", "submissions"] as const) {
      const readyZh = renderViewSummary({ state: { tab }, status: "ready", locale: "zh" });
      expect(readyZh).toMatchObject({ label: "收录实测", value: "3", note: "官方 1 · 社区 2" });
    }
  });

  it("scopes filtered summaries to the active tab without reporting uncomputed sources as 0 and sums aggregate sampleCount", () => {
    const aggZh = renderViewSummary({
      state: { tab: "aggregates", suite: "zh-core" },
      status: "ready",
      locale: "zh",
    });
    expect(aggZh).toMatchObject({ label: "收录实测", value: "2", note: "社区聚合 · 1 组" });
    expect(aggZh.fullText).not.toContain("官方 0");

    const aggEn = renderViewSummary({
      state: { tab: "aggregates", suite: "zh-core" },
      status: "ready",
      locale: "en",
    });
    expect(aggEn).toMatchObject({ label: "Total Runs", value: "2", note: "Community · 1 group" });
    expect(aggEn.fullText).not.toContain("Official 0");

    const subsZh = renderViewSummary({
      state: { tab: "submissions", suite: "zh-core" },
      status: "ready",
      locale: "zh",
    });
    expect(subsZh).toMatchObject({ label: "收录实测", value: "2", note: "社区明细" });
    expect(subsZh.fullText).not.toContain("官方 0");

    const officialZh = renderViewSummary({
      state: { tab: "official", suite: "zh-core" },
      status: "ready",
      locale: "zh",
    });
    expect(officialZh).toMatchObject({ label: "收录实测", value: "1", note: "官方基线" });
    expect(officialZh.fullText).not.toContain("社区 0");

    const loadingFilteredZh = renderViewSummary({
      state: { tab: "aggregates", suite: "zh-core" },
      status: "loading",
      locale: "zh",
    });
    expect(loadingFilteredZh).toMatchObject({ label: "收录实测", value: "—", note: "加载中..." });
    expect(loadingFilteredZh.fullText).not.toContain("官方 0");
    expect(loadingFilteredZh.fullText).not.toContain("社区 0");
  });
});
