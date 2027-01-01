import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { resolveCommunityStatus } from "@/components/site/use-benchmark-data";
import {
  DEFAULT_VIEW_STATE,
  applyViewStatePatch,
  buildViewStateUrl,
  parseHashTab,
  parseViewState,
} from "@/modules/community/benchmark-url-state";
import {
  DEFAULT_CATALOG_BUNDLE_URL,
  DEFAULT_CATALOG_META_URL,
  fetchOfficialCatalogData,
  fetchOfficialCatalogIfChanged,
} from "@/modules/community/official-catalog";
import { sha256HexSync } from "@/modules/community/sha256";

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

describe("lazy community tab status and hash direct-link routing", () => {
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
});
