import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LandingInferYard } from "@/components/landing/landing-inferyard";
import { InferYardGuide } from "@/components/site/benchmarks-inferyard";
import {
  InferYardDownloadButton,
  InferYardDownloadLink,
  InferYardPlatformLinks,
  InferYardPlatformLinksView,
  resolveInferYardDownloadTarget,
} from "@/components/site/inferyard-download";
import { SiteFooter } from "@/components/site/site-footer";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import {
  detectStudioPlatform,
  fetchInferYardReleaseBrowser,
  getCachedInferYardRelease,
  INFERYARD_GITHUB_RELEASE_API_URL,
  INFERYARD_RELEASE_MANIFEST_URL,
  parseInferYardReleaseManifest,
  resetInferYardReleaseCache,
  resolveInferYardManifestUrl,
} from "@/modules/community/inferyard-release";

function makeR2Manifest(tag = "v0.10.0") {
  const version = tag.replace(/^v/, "");
  return {
    tag_name: tag,
    name: tag,
    html_url: `https://github.com/evolocal/inferyard/releases/tag/${tag}`,
    draft: false,
    prerelease: false,
    published_at: "2026-12-20T00:00:00Z",
    assets: [
      {
        name: "SHA256SUMS",
        browser_download_url: `https://updates.evolocal.ai/releases/${tag}/SHA256SUMS`,
        fallback_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/SHA256SUMS`,
        size: 512,
      },
      {
        name: `inferyard-v${version}-darwin-arm64.tar.gz`,
        browser_download_url: `https://updates.evolocal.ai/releases/${tag}/inferyard-v${version}-darwin-arm64.tar.gz`,
        size: 10_000_000,
      },
      {
        name: `inferyard-studio-v${version}-darwin-arm64.dmg`,
        browser_download_url: `https://updates.evolocal.ai/releases/${tag}/inferyard-studio-v${version}-darwin-arm64.dmg`,
        fallback_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/inferyard-studio-v${version}-darwin-arm64.dmg`,
        size: 82_000_000,
      },
      {
        name: `inferyard-studio-v${version}-windows-amd64.exe`,
        browser_download_url: `https://updates.evolocal.ai/releases/${tag}/inferyard-studio-v${version}-windows-amd64.exe`,
        fallback_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/inferyard-studio-v${version}-windows-amd64.exe`,
        size: 91_000_000,
      },
      {
        name: `inferyard-studio-v${version}-linux-amd64.tar.gz`,
        browser_download_url: `https://updates.evolocal.ai/releases/${tag}/inferyard-studio-v${version}-linux-amd64.tar.gz`,
        fallback_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/inferyard-studio-v${version}-linux-amd64.tar.gz`,
        size: 76_000_000,
      },
    ],
  };
}

function makeGitHubRelease(tag = "v0.10.0") {
  const version = tag.replace(/^v/, "");
  return {
    tag_name: tag,
    html_url: `https://github.com/evolocal/inferyard/releases/tag/${tag}`,
    draft: false,
    prerelease: false,
    assets: [
      {
        name: `inferyard-studio-v${version}-darwin-arm64.dmg`,
        browser_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/inferyard-studio-v${version}-darwin-arm64.dmg`,
        size: 82_000_000,
      },
      {
        name: `inferyard-studio-v${version}-windows-amd64.exe`,
        browser_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/inferyard-studio-v${version}-windows-amd64.exe`,
        size: 91_000_000,
      },
      {
        name: `inferyard-studio-v${version}-linux-amd64.tar.gz`,
        browser_download_url: `https://github.com/evolocal/inferyard/releases/download/${tag}/inferyard-studio-v${version}-linux-amd64.tar.gz`,
        size: 76_000_000,
      },
    ],
  };
}

describe("parseInferYardReleaseManifest", () => {
  it("parses R2 primary URLs and explicit GitHub fallback URLs while ignoring non-Studio assets", () => {
    const parsed = parseInferYardReleaseManifest(makeR2Manifest("v0.10.0"));
    expect(parsed).toEqual({
      version: "0.10.0",
      tagName: "v0.10.0",
      releaseUrl: "https://github.com/evolocal/inferyard/releases/tag/v0.10.0",
      assets: {
        macos: {
          platform: "macos",
          assetName: "inferyard-studio-v0.10.0-darwin-arm64.dmg",
          url: "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
          fallbackUrl:
            "https://github.com/evolocal/inferyard/releases/download/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
          size: 82_000_000,
        },
        windows: {
          platform: "windows",
          assetName: "inferyard-studio-v0.10.0-windows-amd64.exe",
          url: "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-windows-amd64.exe",
          fallbackUrl:
            "https://github.com/evolocal/inferyard/releases/download/v0.10.0/inferyard-studio-v0.10.0-windows-amd64.exe",
          size: 91_000_000,
        },
        linux: {
          platform: "linux",
          assetName: "inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          url: "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          fallbackUrl:
            "https://github.com/evolocal/inferyard/releases/download/v0.10.0/inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          size: 76_000_000,
        },
      },
    });
  });

  it("synthesizes GitHub fallbackUrl and releaseUrl for legacy manifests without fallback_download_url", () => {
    const parsed = parseInferYardReleaseManifest({
      tag_name: "0.9.5",
      draft: false,
      prerelease: false,
      assets: [
        {
          name: "inferyard-studio-v0.9.5-darwin-arm64.dmg",
          browser_download_url:
            "https://updates.evolocal.ai/releases/0.9.5/inferyard-studio-v0.9.5-darwin-arm64.dmg",
          size: -10,
        },
      ],
    });
    expect(parsed).toEqual({
      version: "0.9.5",
      tagName: "0.9.5",
      releaseUrl: "https://github.com/evolocal/inferyard/releases/tag/0.9.5",
      assets: {
        macos: {
          platform: "macos",
          assetName: "inferyard-studio-v0.9.5-darwin-arm64.dmg",
          url: "https://updates.evolocal.ai/releases/0.9.5/inferyard-studio-v0.9.5-darwin-arm64.dmg",
          fallbackUrl:
            "https://github.com/evolocal/inferyard/releases/download/0.9.5/inferyard-studio-v0.9.5-darwin-arm64.dmg",
          size: null,
        },
      },
    });
  });

  it("ignores draft, prerelease, invalid tags, and manifests with no Studio assets", () => {
    expect(parseInferYardReleaseManifest(null)).toBeNull();
    expect(parseInferYardReleaseManifest({ ...makeR2Manifest(), draft: true })).toBeNull();
    expect(parseInferYardReleaseManifest({ ...makeR2Manifest(), prerelease: true })).toBeNull();
    expect(parseInferYardReleaseManifest({ ...makeR2Manifest(), tag_name: "v0.10.0-rc.1" })).toBeNull();
    expect(parseInferYardReleaseManifest({ ...makeR2Manifest(), tag_name: "latest" })).toBeNull();
    expect(
      parseInferYardReleaseManifest({
        tag_name: "v0.10.0",
        assets: [
          {
            name: "SHA256SUMS",
            browser_download_url: "https://updates.evolocal.ai/releases/v0.10.0/SHA256SUMS",
          },
        ],
      }),
    ).toBeNull();
  });

  it("rejects non-HTTPS, javascript:, control-char, and credentialed URLs safely", () => {
    const parsed = parseInferYardReleaseManifest({
      tag_name: "v0.10.0",
      html_url: "javascript:alert(1)",
      assets: [
        {
          name: "inferyard-studio-v0.10.0-darwin-arm64.dmg",
          browser_download_url: "javascript:alert(1)",
          size: 100,
        },
        {
          name: "inferyard-studio-v0.10.0-windows-amd64.exe",
          browser_download_url:
            "http://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-windows-amd64.exe",
          size: 100,
        },
        {
          name: "inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          browser_download_url:
            "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          fallback_download_url: "https://evil.example/a\r\nb",
          size: 76_000_000,
        },
      ],
    });

    expect(parsed).toEqual({
      version: "0.10.0",
      tagName: "v0.10.0",
      releaseUrl: "https://github.com/evolocal/inferyard/releases/tag/v0.10.0",
      assets: {
        linux: {
          platform: "linux",
          assetName: "inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          url: "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          fallbackUrl:
            "https://github.com/evolocal/inferyard/releases/download/v0.10.0/inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          size: 76_000_000,
        },
      },
    });

    expect(
      parseInferYardReleaseManifest({
        tag_name: "v0.10.0",
        assets: [
          {
            name: "inferyard-studio-v0.10.0-darwin-arm64.dmg",
            browser_download_url: "https://user:pass@updates.evolocal.ai/file.dmg",
          },
          {
            name: "inferyard-studio-v0.10.0-windows-amd64.exe",
            browser_download_url: "https://updates.evolocal.ai/file.exe\n",
          },
        ],
      }),
    ).toBeNull();
  });
});

describe("detectStudioPlatform", () => {
  it("detects desktop macOS, Windows, and Linux accurately", () => {
    expect(
      detectStudioPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0",
        "MacIntel",
      ),
    ).toBe("macos");
    expect(detectStudioPlatform("InferYard/1.0 (Darwin; arm64)")).toBe("macos");
    expect(detectStudioPlatform("", "macOS")).toBe("macos");

    expect(
      detectStudioPlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
        "Win32",
      ),
    ).toBe("windows");
    expect(detectStudioPlatform("", "Windows")).toBe("windows");

    expect(
      detectStudioPlatform(
        "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
        "Linux x86_64",
      ),
    ).toBe("linux");
    expect(detectStudioPlatform("Mozilla/5.0 (X11; Ubuntu; Linux x86_64)")).toBe("linux");
  });

  it("returns null for iOS, Android, ChromeOS, and unknown user agents", () => {
    expect(
      detectStudioPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)", "iPhone"),
    ).toBeNull();
    expect(
      detectStudioPlatform("Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X)", "iPad"),
    ).toBeNull();
    expect(
      detectStudioPlatform("Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)", "iPod"),
    ).toBeNull();
    expect(
      detectStudioPlatform(
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile Safari/537.36",
        "Linux armv81",
      ),
    ).toBeNull();
    expect(
      detectStudioPlatform("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)", "Linux x86_64"),
    ).toBeNull();
    expect(detectStudioPlatform("curl/8.7.1")).toBeNull();
    expect(detectStudioPlatform("")).toBeNull();
  });
});

describe("fetchInferYardReleaseBrowser", () => {
  beforeEach(() => {
    resetInferYardReleaseCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves manifest URL overrides and disabled flags", () => {
    expect(resolveInferYardManifestUrl(undefined)).toBe(INFERYARD_RELEASE_MANIFEST_URL);
    expect(resolveInferYardManifestUrl("https://cdn.example.com/latest.json")).toBe(
      "https://cdn.example.com/latest.json",
    );
    expect(resolveInferYardManifestUrl("off")).toBeNull();
    expect(resolveInferYardManifestUrl("disabled")).toBeNull();
  });

  it("fetches R2 latest.json as a CORS simple request without calling GitHub API", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(url).toBe(INFERYARD_RELEASE_MANIFEST_URL);
      expect(init?.mode).toBe("cors");
      expect(init?.credentials).toBe("omit");
      expect(init?.headers).toBeUndefined();
      return new Response(JSON.stringify(makeR2Manifest("v0.10.0")), { status: 200 });
    });

    const release = await fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(release?.version).toBe("0.10.0");
    expect(release?.assets.macos?.url).toBe(
      "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
    );
    expect(release?.assets.macos?.fallbackUrl).toBe(
      "https://github.com/evolocal/inferyard/releases/download/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
    );
  });

  it("automatically falls back to GitHub Releases API when R2 fails or returns invalid data", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      calls.push(target);
      expect(init?.mode).toBe("cors");
      expect(init?.credentials).toBe("omit");
      expect(init?.headers).toBeUndefined();

      if (target === INFERYARD_RELEASE_MANIFEST_URL) {
        throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify(makeGitHubRelease("v0.10.1")), { status: 200 });
    });

    const release = await fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(calls).toEqual([INFERYARD_RELEASE_MANIFEST_URL, INFERYARD_GITHUB_RELEASE_API_URL]);
    expect(release?.version).toBe("0.10.1");
    expect(release?.assets.windows?.url).toBe(
      "https://github.com/evolocal/inferyard/releases/download/v0.10.1/inferyard-studio-v0.10.1-windows-amd64.exe",
    );

    resetInferYardReleaseCache();
    const invalidPrimaryFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === INFERYARD_RELEASE_MANIFEST_URL) {
        return new Response(JSON.stringify({ tag_name: "v0.10.1", assets: [] }), { status: 200 });
      }
      return new Response(JSON.stringify(makeGitHubRelease("v0.10.1")), { status: 200 });
    });
    const fallbackFromEmpty = await fetchInferYardReleaseBrowser({
      fetchImpl: invalidPrimaryFetch as unknown as typeof fetch,
    });
    expect(fallbackFromEmpty?.version).toBe("0.10.1");
    expect(invalidPrimaryFetch).toHaveBeenCalledTimes(2);
  });

  it("returns null cleanly when both R2 and GitHub API fail", async () => {
    const fetchMock = vi.fn(async () => new Response("unavailable", { status: 503 }));
    const release = await fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(release).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getCachedInferYardRelease()).toBeNull();
  });

  it("deduplicates concurrent requests and caches resolved release info", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const pendingA = fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const pendingB = fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFetch(new Response(JSON.stringify(makeR2Manifest("v0.10.2")), { status: 200 }));

    const [a, b] = await Promise.all([pendingA, pendingB]);
    expect(a).toEqual(b);
    expect(a?.version).toBe("0.10.2");

    const cached = await fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(cached?.version).toBe("0.10.2");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getCachedInferYardRelease()?.version).toBe("0.10.2");
  });

  it("emits structured inferyard_release_fetch_failed and inferyard_release_fallback warnings on R2 failure", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === INFERYARD_RELEASE_MANIFEST_URL) {
        return new Response("Bad Gateway", { status: 502 });
      }
      return new Response(JSON.stringify(makeGitHubRelease("v0.10.3")), { status: 200 });
    });

    const release = await fetchInferYardReleaseBrowser({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(release?.version).toBe("0.10.3");
    const warnings = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: "warn",
          component: "community:inferyard-release",
          event: "inferyard_release_fetch_failed",
          url: INFERYARD_RELEASE_MANIFEST_URL,
          status: 502,
        }),
        expect.objectContaining({
          level: "warn",
          component: "community:inferyard-release",
          event: "inferyard_release_fallback",
          url: INFERYARD_RELEASE_MANIFEST_URL,
          fallback_url: INFERYARD_GITHUB_RELEASE_API_URL,
          status: 502,
        }),
      ]),
    );
    for (const w of warnings) {
      expect(typeof w.elapsed_ms).toBe("number");
    }
  });

  it("decouples per-caller timeoutMs from shared inFlightCache so an 8000ms caller joining a 5ms caller succeeds", async () => {
    const slowFetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(new Response(JSON.stringify(makeR2Manifest("v1.2.3")), { status: 200 }));
          }, 40);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    ) as unknown as typeof fetch;

    const pShort = fetchInferYardReleaseBrowser({
      manifestUrl: "https://updates.evolocal.ai/latest.json",
      githubApiUrl: null,
      timeoutMs: 5,
      fetchImpl: slowFetch,
    });
    const pLong = fetchInferYardReleaseBrowser({
      manifestUrl: "https://updates.evolocal.ai/latest.json",
      githubApiUrl: null,
      timeoutMs: 8000,
      fetchImpl: slowFetch,
    });

    const [rShort, rLong] = await Promise.all([pShort, pLong]);
    expect(rShort).toBeNull();
    expect(rLong?.version).toBe("1.2.3");
    // 8000ms caller does not join an already-in-flight 5ms entry (attemptTimeoutMs < callerTimeoutMs).
    expect(slowFetch).toHaveBeenCalledTimes(2);

    // Reverse order: 8000ms caller first, 5ms caller joins second and times out without aborting first.
    resetInferYardReleaseCache();
    vi.mocked(slowFetch).mockClear();
    const pLongFirst = fetchInferYardReleaseBrowser({
      manifestUrl: "https://updates.evolocal.ai/latest.json",
      githubApiUrl: null,
      timeoutMs: 8000,
      fetchImpl: slowFetch,
    });
    const pShortSecond = fetchInferYardReleaseBrowser({
      manifestUrl: "https://updates.evolocal.ai/latest.json",
      githubApiUrl: null,
      timeoutMs: 5,
      fetchImpl: slowFetch,
    });
    const [rLongFirst, rShortSecond] = await Promise.all([pLongFirst, pShortSecond]);
    expect(rShortSecond).toBeNull();
    expect(rLongFirst?.version).toBe("1.2.3");
    expect(slowFetch).toHaveBeenCalledTimes(1);

    // Sole caller timing out immediately aborts the underlying fetch once no waiters remain.
    resetInferYardReleaseCache();
    let observedSignal: AbortSignal | null | undefined;
    const hangingFetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          observedSignal = init?.signal;
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    ) as unknown as typeof fetch;
    const soloResult = await fetchInferYardReleaseBrowser({
      manifestUrl: "https://updates.evolocal.ai/latest.json",
      githubApiUrl: null,
      timeoutMs: 20,
      fetchImpl: hangingFetch,
    });
    expect(soloResult).toBeNull();
    expect(observedSignal?.aborted).toBe(true);
  });

  it("preserves full fallback timeout budget when primary hangs past timeoutMs while fallback succeeds", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let primarySignal: AbortSignal | undefined;
    let fallbackSignal: AbortSignal | undefined;
    const calls: string[] = [];

    const hangingPrimaryFetch = vi.fn(
      (url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const target = String(url);
          calls.push(target);
          if (target === INFERYARD_RELEASE_MANIFEST_URL) {
            primarySignal = init?.signal ?? undefined;
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
            return;
          }
          fallbackSignal = init?.signal ?? undefined;
          const timer = setTimeout(() => {
            resolve(new Response(JSON.stringify(makeGitHubRelease("v0.10.9")), { status: 200 }));
          }, 20);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    ) as unknown as typeof fetch;

    const release = await fetchInferYardReleaseBrowser({
      manifestUrl: INFERYARD_RELEASE_MANIFEST_URL,
      githubApiUrl: INFERYARD_GITHUB_RELEASE_API_URL,
      timeoutMs: 60,
      fetchImpl: hangingPrimaryFetch,
    });

    expect(release).not.toBeNull();
    expect(release?.version).toBe("0.10.9");
    expect(calls).toEqual([INFERYARD_RELEASE_MANIFEST_URL, INFERYARD_GITHUB_RELEASE_API_URL]);
    expect(primarySignal?.aborted).toBe(true);
    expect(fallbackSignal?.aborted).toBe(false);
    expect(getCachedInferYardRelease()?.version).toBe("0.10.9");

    // Also verify bypassCache mode preserves fallback budget when primary hangs.
    calls.length = 0;
    const bypassed = await fetchInferYardReleaseBrowser({
      manifestUrl: INFERYARD_RELEASE_MANIFEST_URL,
      githubApiUrl: INFERYARD_GITHUB_RELEASE_API_URL,
      timeoutMs: 60,
      bypassCache: true,
      fetchImpl: hangingPrimaryFetch,
    });
    expect(bypassed?.version).toBe("0.10.9");
    expect(calls).toEqual([INFERYARD_RELEASE_MANIFEST_URL, INFERYARD_GITHUB_RELEASE_API_URL]);
  });
});

describe("InferYard download components SSR & hydration safety", () => {
  beforeEach(() => {
    resetInferYardReleaseCache();
  });

  it("renders GitHub Releases fallback href and plain platform list during SSR even when cache is warm", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(makeR2Manifest("v0.10.0")), { status: 200 }));
    await fetchInferYardReleaseBrowser({ fetchImpl: fetchMock as unknown as typeof fetch });
    expect(getCachedInferYardRelease()?.version).toBe("0.10.0");

    const $link = load(
      renderToStaticMarkup(createElement(InferYardDownloadLink, { locale: "en", className: "v-btn" }, "Download")),
    );
    expect($link("a").attr("href")).toBe(INFERYARD_DOWNLOAD_URL);

    const $btn = load(
      renderToStaticMarkup(createElement(InferYardDownloadButton, { locale: "zh" }, "下载 Studio")),
    );
    expect($btn("a").attr("href")).toBe(INFERYARD_DOWNLOAD_URL);
    expect($btn("a").text()).toContain("在新标签页打开");

    const $platforms = load(
      renderToStaticMarkup(createElement(InferYardPlatformLinks, { locale: "en", className: "v-inferyard__platforms" })),
    );
    expect($platforms(".v-inferyard__platforms").text()).toBe("macOS · Windows · Linux");
    expect($platforms("a")).toHaveLength(0);

    const $landing = load(renderToStaticMarkup(LandingInferYard({ locale: "en" })));
    expect($landing(`a[href="${INFERYARD_DOWNLOAD_URL}"]`)).toHaveLength(1);
    expect($landing(".v-inferyard__platforms").text()).toBe("macOS · Windows · Linux");

    const $guide = load(renderToStaticMarkup(createElement(InferYardGuide, { locale: "zh" })));
    expect($guide(`a[href="${INFERYARD_DOWNLOAD_URL}"]`)).toHaveLength(1);
    expect($guide.root().text()).toContain("macOS · Windows · Linux");

    const $footer = load(renderToStaticMarkup(SiteFooter({ locale: "en" })));
    expect($footer(`a[href="${INFERYARD_DOWNLOAD_URL}"]`).text()).toBe("Download Studio");
  });

  it("resolves direct R2 installer URLs after mount and renders platform links plus GitHub Releases fallback", () => {
    const release = parseInferYardReleaseManifest(makeR2Manifest("v0.10.0"))!;

    expect(resolveInferYardDownloadTarget(release, "macos", "en")).toEqual({
      href: "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
      title: "Download InferYard Studio v0.10.0 for macOS",
      srSuffix: " (macOS, v0.10.0)",
    });
    expect(resolveInferYardDownloadTarget(release, "windows", "zh")).toEqual({
      href: "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-windows-amd64.exe",
      title: "下载 InferYard Studio v0.10.0（Windows）",
      srSuffix: "（Windows，v0.10.0）",
    });
    expect(resolveInferYardDownloadTarget(release, null, "en")).toEqual({
      href: INFERYARD_DOWNLOAD_URL,
      title: undefined,
      srSuffix: null,
    });

    const $en = load(
      renderToStaticMarkup(
        createElement(InferYardPlatformLinksView, {
          release,
          platform: "macos",
          locale: "en",
          className: "v-inferyard__platforms",
        }),
      ),
    );
    expect($en(".v-inferyard__platforms").text()).toContain("v0.10.0");
    expect($en("a")).toHaveLength(4);
    expect($en('a:contains("macOS")').attr("href")).toBe(release.assets.macos!.url);
    expect($en('a:contains("macOS")').attr("class")).toContain("text-ink");
    expect($en('a:contains("Windows")').attr("href")).toBe(release.assets.windows!.url);
    expect($en('a:contains("Linux")').attr("href")).toBe(release.assets.linux!.url);
    expect($en('a:contains("GitHub Releases")').attr("href")).toBe(release.releaseUrl);
    expect($en('a:contains("GitHub Releases")').attr("target")).toBe("_blank");

    const $zh = load(
      renderToStaticMarkup(
        createElement(InferYardPlatformLinksView, {
          release,
          platform: null,
          locale: "zh",
          className: "v-inferyard__platforms",
        }),
      ),
    );
    expect($zh('a:contains("GitHub 发布页")').attr("href")).toBe(release.releaseUrl);
  });
});
