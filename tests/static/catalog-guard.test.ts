import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_CATALOG_BUNDLE_URL,
  DEFAULT_CATALOG_META_URL,
  fetchOfficialCatalogData,
  fetchOfficialCatalogSha256,
} from "@/modules/community/official-catalog";

import { shouldEnforceOfficialCatalog } from "../../scripts/build-static";
import { fetchRemoteHash } from "../../scripts/public-hash";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("official catalog strict guard & R2 failure diagnostics", () => {
  it("logs structured error on R2 failure and degrades in non-strict mode while throwing in strict mode", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch502 = vi.fn(async () => new Response("bad gateway", { status: 502 }));

    const degraded = await fetchOfficialCatalogData({
      bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
      fetchImpl: fetch502 as unknown as typeof fetch,
    });
    expect(degraded).toEqual({ benchmarks: [], artifactMeta: {}, sha256: null });

    await expect(
      fetchOfficialCatalogData({
        bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
        fetchImpl: fetch502 as unknown as typeof fetch,
        strict: true,
      }),
    ).rejects.toThrow(/HTTP 502/);

    expect(errSpy).toHaveBeenCalledTimes(2);
    const firstLog = JSON.parse(String(errSpy.mock.calls[0]![0]));
    expect(firstLog).toMatchObject({
      level: "error",
      component: "community:official-catalog",
      event: "official_catalog_fetch_failed",
      url: DEFAULT_CATALOG_BUNDLE_URL,
      status: 502,
      strict: false,
    });
    expect(typeof firstLog.elapsed_ms).toBe("number");

    const secondLog = JSON.parse(String(errSpy.mock.calls[1]![0]));
    expect(secondLog).toMatchObject({
      event: "official_catalog_fetch_failed",
      status: 502,
      strict: true,
    });
  });

  it("throws with cause on network timeout/invalid JSON/empty bundle in strict mode and bypasses when disabled", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const netErr = new TypeError("fetch failed: timeout");
    const fetchThrow = vi.fn(async () => {
      throw netErr;
    });
    await expect(
      fetchOfficialCatalogData({
        bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
        fetchImpl: fetchThrow as unknown as typeof fetch,
        strict: true,
      }),
    ).rejects.toThrow(/fetch failed: timeout/);

    const badJsonFetch = vi.fn(async () => new Response("{not-json", { status: 200 }));
    await expect(
      fetchOfficialCatalogData({
        bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
        fetchImpl: badJsonFetch as unknown as typeof fetch,
        strict: true,
      }),
    ).rejects.toThrow();

    const emptyCatalogFetch = vi.fn(
      async () => new Response(JSON.stringify({ catalog: { models: [] }, evidence: {} }), { status: 200 }),
    );
    await expect(
      fetchOfficialCatalogData({
        bundleUrl: DEFAULT_CATALOG_BUNDLE_URL,
        fetchImpl: emptyCatalogFetch as unknown as typeof fetch,
        strict: true,
      }),
    ).rejects.toThrow(/0 benchmarks/);

    await expect(
      fetchOfficialCatalogData({
        bundleUrl: "off",
        strict: true,
      }),
    ).resolves.toEqual({ benchmarks: [], artifactMeta: {}, sha256: null });

    expect(errSpy).toHaveBeenCalledTimes(3);
  });

  it("emits structured warning when catalog-meta.json fetch fails or returns invalid sha256", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failFetch = vi.fn(async () => new Response("err", { status: 503 }));

    await expect(
      fetchOfficialCatalogSha256({
        metaUrl: DEFAULT_CATALOG_META_URL,
        fetchImpl: failFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
      level: "warn",
      component: "community:official-catalog",
      event: "official_catalog_meta_fetch_failed",
      url: DEFAULT_CATALOG_META_URL,
      status: 503,
    });
  });

  it("enforces strict official catalog in build-static unless disabled or ALLOW_EMPTY_OFFICIAL_CATALOG=1", () => {
    expect(shouldEnforceOfficialCatalog({})).toBe(true);
    expect(shouldEnforceOfficialCatalog({ INFERYARD_CATALOG_BUNDLE_URL: DEFAULT_CATALOG_BUNDLE_URL })).toBe(true);
    expect(shouldEnforceOfficialCatalog({ INFERYARD_CATALOG_BUNDLE_URL: "off" })).toBe(false);
    expect(shouldEnforceOfficialCatalog({ INFERYARD_CATALOG_BUNDLE_URL: "DISABLED" })).toBe(false);
    expect(shouldEnforceOfficialCatalog({ ALLOW_EMPTY_OFFICIAL_CATALOG: "1" })).toBe(false);
  });

  it("emits structured warnings when public-hash fetchRemoteHash fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const httpFail = vi.fn(async () => new Response("boom", { status: 502 }));
    await expect(fetchRemoteHash("https://evolocal.ai/data/meta.json", httpFail as unknown as typeof fetch)).resolves.toBeNull();

    const netFail = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    await expect(fetchRemoteHash("https://evolocal.ai/data/meta.json", netFail as unknown as typeof fetch)).resolves.toBeNull();

    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
      level: "warn",
      component: "script:public-hash",
      event: "public_hash_remote_fetch_failed",
      status: 502,
    });
    expect(JSON.parse(String(warnSpy.mock.calls[1]![0]))).toMatchObject({
      level: "warn",
      component: "script:public-hash",
      event: "public_hash_remote_fetch_failed",
      error: { message: "ECONNRESET" },
    });
  });
});
