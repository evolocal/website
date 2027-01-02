import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { subscribeSharedAuthMeta } from "@/components/site/auth-nav-control";
import { CliInstallSnippet } from "@/components/site/cli-install-snippet";
import { resolveDownloadWithFallback } from "@/components/site/inferyard-download";
import { resolveLiveSwitchLocaleHref } from "@/components/site/language-toggle";
import { SearchScopeStrip, SearchStage } from "@/components/site/search-layout";
import {
  consumeSearchInputFocusRequest,
  requestSearchInputFocus,
  shouldTriggerSearchShortcut,
} from "@/components/site/search-shortcut";
import { INFERYARD_INSTALL_COMMAND } from "@/lib/site";
import * as supabaseBrowser from "@/lib/supabase-browser";
import {
  hasStoredSupabaseAuthSession,
  notifySupabaseAuthActivated,
  resetSupabaseAuthActivationForTests,
  shouldActivateSupabaseAuth,
} from "@/lib/supabase-config";
import {
  getBenchmarkDataCacheVersion,
  invalidateBenchmarkDataCache,
} from "@/modules/community/benchmark-cache-epoch";
import {
  loadStaticBenchmarks,
  resetStaticLoaderCacheForTests,
} from "@/modules/static/client-loader";
import { handlePublicBenchmarksRequest } from "../supabase/functions/public-benchmarks/handler";
import { handleWorkerFetch, type AssetsFetcher } from "../worker/index";

const SRC_DIR = path.resolve(process.cwd(), "src");

describe("website performance, caching, and impatient-user UX invariants", () => {
  afterEach(() => {
    resetStaticLoaderCacheForTests();
    resetSupabaseAuthActivationForTests();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("keeps RootLayout, AuthNavControl, public benchmark views, and search free of heavy static imports and prefetch storms", () => {
    const layoutSource = readFileSync(path.join(SRC_DIR, "app/root-document.tsx"), "utf8");
    expect(layoutSource).toContain("webmcp-registrar-gate");
    expect(layoutSource).not.toContain('from "@/components/site/webmcp-registrar"');

    const authSource = readFileSync(path.join(SRC_DIR, "components/site/auth-nav-control.tsx"), "utf8");
    expect(authSource).toContain('from "@/lib/supabase-config"');
    expect(authSource).not.toContain('from "@/lib/supabase-browser"');
    expect(authSource).not.toContain('from "@/modules/community/client-api"');

    for (const rel of [
      "modules/community/client-api.ts",
      "modules/community/client-paging-api.ts",
      "components/site/feedback-form-view.tsx",
      "components/site/benchmarks-submissions-view.tsx",
      "components/site/me-workspace.tsx",
      "components/site/pelican-gallery.tsx",
      "components/site/user-space-view.tsx",
    ]) {
      const source = readFileSync(path.join(SRC_DIR, rel), "utf8");
      expect(source, `${rel} must not statically import supabase-browser`).not.toContain(
        'from "@/lib/supabase-browser"',
      );
    }

    const searchViewSource = readFileSync(
      path.join(SRC_DIR, "components/site/static-search-view.tsx"),
      "utf8",
    );
    expect(searchViewSource).not.toContain('from "@/modules/blog/parse"');

    for (const rel of ["components/site/site-header.tsx", "components/site/site-footer.tsx"]) {
      const source = readFileSync(path.join(SRC_DIR, rel), "utf8");
      const linkOpenings = source.match(/<Link\b[\s\S]*?>/g) ?? [];
      expect(linkOpenings.length).toBeGreaterThan(0);
      for (const opening of linkOpenings) {
        expect(opening, `${rel} Link missing prefetch={false}: ${opening}`).toContain(
          "prefetch={false}",
        );
      }
    }

    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      location: { pathname: "/" },
      localStorage: {
        get length() {
          return storage.size;
        },
        key: (i: number) => [...storage.keys()][i] ?? null,
        getItem: (k: string) => storage.get(k) ?? null,
      },
    });
    expect(hasStoredSupabaseAuthSession()).toBe(false);
    expect(shouldActivateSupabaseAuth()).toBe(false);
    storage.set("sb-abcxyz-auth-token-code-verifier", "verifier");
    expect(hasStoredSupabaseAuthSession()).toBe(true);
    storage.clear();
    storage.set("sb-abcxyz-auth-token", '{"access_token":"tok"}');
    expect(hasStoredSupabaseAuthSession()).toBe(true);
  });

  it("updates AuthNavControl immediately on same-tab PKCE auth activation without hard reload", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const emptyStorage = { length: 0, key: () => null, getItem: () => null };
    vi.stubGlobal("window", {
      location: { pathname: "/" },
      localStorage: emptyStorage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    let currentSession: { user: { user_metadata: Record<string, unknown> } } | null = null;
    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: currentSession } })),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      },
    };
    const spy = vi
      .spyOn(supabaseBrowser, "getSupabaseBrowserClient")
      .mockReturnValue(mockClient as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);

    const observed: Array<Record<string, unknown> | null> = [];
    const unsubscribe = subscribeSharedAuthMeta((meta) => observed.push(meta));
    try {
      expect(observed).toEqual([null]);
      expect(spy).not.toHaveBeenCalled();

      currentSession = { user: { user_metadata: { user_name: "octocat" } } };
      notifySupabaseAuthActivated();
      await new Promise((resolve) => setTimeout(resolve, 15));

      expect(spy).toHaveBeenCalledTimes(1);
      expect(observed.at(-1)).toEqual({ user_name: "octocat" });
    } finally {
      unsubscribe();
    }
  });

  it("caches resolved static JSON snapshots per env.ASSETS instance in the Cloudflare Worker", async () => {
    let fetchCount = 0;
    const assets: AssetsFetcher = {
      async fetch(input) {
        fetchCount += 1;
        const pathname = new URL(input instanceof Request ? input.url : String(input)).pathname;
        if (pathname === "/data/tools.json") {
          return Response.json({
            tools: [
              {
                slug: "ollama",
                name: "Ollama",
                tagline: "Local LLM runtime",
                category: "inference",
                platforms: ["macos"],
                license: "MIT",
                isOpenSource: true,
                pricing: "open",
                hardware: "cpu",
                stars: 1000,
                featured: true,
                verifiedAt: "2026-12-01T00:00:00Z",
                searchTitle: "ollama",
                searchBody: "local llm runtime",
              },
            ],
          });
        }
        if (pathname === "/data/blog.json") return Response.json({ posts: [] });
        if (pathname === "/data/feed.json") return Response.json({ items: [] });
        if (pathname === "/data/benchmarks.json") return Response.json({ benchmarks: [] });
        return new Response("Not Found", { status: 404 });
      },
    };

    const req1 = await handleWorkerFetch(
      new Request("https://evolocal.ai/.well-known/search?q=ollama"),
      { ASSETS: assets },
    );
    expect(req1.status).toBe(200);
    expect(fetchCount).toBe(4);

    const req2 = await handleWorkerFetch(
      new Request("https://evolocal.ai/.well-known/search?q=ollama"),
      { ASSETS: assets },
    );
    expect(req2.status).toBe(200);
    expect(fetchCount).toBe(4);
  });

  it("serves public-benchmarks 304/200 from LRU byte-bounded isolate cache, bypasses q/before, and sends Prefer: count=exact on every page", async () => {
    const subs = Array.from({ length: 4 }, (_, i) => ({ id: 4 - i, artifact_id: `m-${i}` }));
    const preferHeadersByOffset: Array<{ offset: number; prefer: string | null }> = [];
    let upstreamCalls = 0;
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      upstreamCalls += 1;
      const url = new URL(input instanceof Request ? input.url : String(input));
      const headers = new Headers(init?.headers);
      if (url.pathname.endsWith("public_community_aggregates")) {
        return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
      }
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const limit = Number(url.searchParams.get("limit") ?? "2");
      preferHeadersByOffset.push({ offset, prefer: headers.get("Prefer") });
      const slice = subs.slice(offset, offset + limit);
      const range =
        slice.length > 0 ? `${offset}-${offset + slice.length - 1}/${subs.length}` : `*/${subs.length}`;
      return Response.json(slice, { status: 200, headers: { "Content-Range": range } });
    }) as typeof fetch;

    let nowMs = 1_700_000_000_000;
    const deps = {
      supabaseUrl: "https://supabase.example.test",
      supabaseAnonKey: "sb_publishable_test",
      fetchImpl: mockFetch,
      pageSize: 2,
      rowCap: 10,
      cacheTtlMs: 30_000,
      now: () => nowMs,
    };

    const res1 = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      deps,
    );
    expect(res1.status).toBe(200);
    const etag = res1.headers.get("ETag")!;
    expect(preferHeadersByOffset).toEqual([
      { offset: 0, prefer: "count=exact" },
      { offset: 2, prefer: "count=exact" },
    ]);
    const callsAfterFirst = upstreamCalls;

    const res304 = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
        headers: { "If-None-Match": etag },
      }),
      deps,
    );
    expect(res304.status).toBe(304);
    expect(upstreamCalls).toBe(callsAfterFirst);

    const resCached200 = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      deps,
    );
    expect(resCached200.status).toBe(200);
    expect(upstreamCalls).toBe(callsAfterFirst);

    await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks?scope=submissions&q=qwen"),
      deps,
    );
    const callsAfterQ1 = upstreamCalls;
    await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks?scope=submissions&q=qwen"),
      deps,
    );
    expect(upstreamCalls).toBeGreaterThan(callsAfterQ1);

    nowMs += 30_001;
    const resRefreshed = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      deps,
    );
    expect(resRefreshed.status).toBe(200);
    expect(upstreamCalls).toBeGreaterThan(callsAfterQ1);

    const prevVersion = getBenchmarkDataCacheVersion();
    invalidateBenchmarkDataCache();
    expect(getBenchmarkDataCacheVersion()).toBe(prevVersion + 1);
  });

  it("preserves live query/hash on locale switch, triggers search shortcuts safely, and recovers download fallback URLs", async () => {
    expect(
      resolveLiveSwitchLocaleHref("/directory", "zh", {
        pathname: "/directory",
        search: "?category=inference&q=ollama",
        hash: "#list",
      }),
    ).toBe("/zh/directory?category=inference&q=ollama#list");

    expect(
      resolveLiveSwitchLocaleHref("/zh/benchmarks/core", "en", {
        pathname: "/zh/benchmarks/core",
        search: "?source=community",
        hash: "",
      }),
    ).toBe("/benchmarks/core?source=community");

    expect(
      shouldTriggerSearchShortcut(
        { key: "/", metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false },
        { tagName: "BODY" },
      ),
    ).toBe(true);
    expect(
      shouldTriggerSearchShortcut(
        { key: "k", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, defaultPrevented: false },
        { tagName: "DIV" },
      ),
    ).toBe(true);
    expect(
      shouldTriggerSearchShortcut(
        { key: "k", metaKey: false, ctrlKey: true, altKey: false, shiftKey: true, defaultPrevented: false },
        { tagName: "BODY" },
      ),
    ).toBe(false);
    expect(
      shouldTriggerSearchShortcut(
        { key: "/", metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false },
        { tagName: "INPUT" },
      ),
    ).toBe(false);

    const sessionStore = new Map<string, string>();
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (k: string) => sessionStore.get(k) ?? null,
        setItem: (k: string, v: string) => sessionStore.set(k, v),
        removeItem: (k: string) => sessionStore.delete(k),
      },
    });
    expect(consumeSearchInputFocusRequest()).toBe(false);
    requestSearchInputFocus();
    expect(consumeSearchInputFocusRequest()).toBe(true);
    expect(consumeSearchInputFocusRequest()).toBe(false);

    const primary = "https://updates.evolocal.ai/releases/v0.10.0/studio.dmg";
    const fallback = "https://github.com/evolocal/inferyard/releases/download/v0.10.0/studio.dmg";
    const okHead = vi.fn(async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
    const failHead = vi.fn(async () => new Response(null, { status: 503 })) as unknown as typeof fetch;
    const errHead = vi.fn(async () => {
      throw new TypeError("network down");
    }) as unknown as typeof fetch;

    expect(await resolveDownloadWithFallback(primary, fallback, okHead)).toBe(primary);
    expect(await resolveDownloadWithFallback(primary, fallback, failHead)).toBe(fallback);
    expect(await resolveDownloadWithFallback(primary, fallback, errHead)).toBe(fallback);

    const $cliEn = load(renderToStaticMarkup(createElement(CliInstallSnippet, { locale: "en" })));
    expect($cliEn("code").text()).toBe(INFERYARD_INSTALL_COMMAND);
    const $cliZh = load(renderToStaticMarkup(createElement(CliInstallSnippet, { locale: "zh" })));
    expect($cliZh("code").text()).toBe(INFERYARD_INSTALL_COMMAND);
  });

  it("loads benchmarks snapshot lazily for search and renders benchmarks hits in SearchStage and SearchScopeStrip", async () => {
    const staticSearchSrc = readFileSync(
      path.join(SRC_DIR, "components/site/static-search-view.tsx"),
      "utf8",
    );
    expect(staticSearchSrc).toContain("if (!q) return;");
    expect(staticSearchSrc).toContain('inputId="site-search-input"');
    expect(staticSearchSrc).toContain("loadStaticBenchmarks");

    const $hits = load(
      renderToStaticMarkup(
        createElement(
          SearchStage,
          { locale: "en", counts: { tools: 2, benchmarks: 3, posts: 1, items: 0 } },
          createElement("span", null, "form"),
        ),
      ),
    );
    expect($hits.text()).toContain("6 results");
    expect($hits('a[href="#search-benchmarks"]')).toHaveLength(1);

    const $scopes = load(renderToStaticMarkup(createElement(SearchScopeStrip, { locale: "en" })));
    expect($scopes('a[href="/benchmarks"]')).toHaveLength(1);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ benchmarks: [{ id: "b1" }] })),
    );
    const loaded = await loadStaticBenchmarks();
    expect(loaded.benchmarks).toHaveLength(1);
  });

  it("keeps native scrollbars visible and prevents reintroducing retired custom scrollbar and CPU dither engines", () => {
    for (const retiredRel of [
      "components/ui/scroll-area",
      "components/effect",
      "modules/ascii-dither",
      "app/scrollbars.css",
    ]) {
      expect(existsSync(path.join(SRC_DIR, retiredRel)), `${retiredRel} must remain removed`).toBe(
        false,
      );
    }

    const globalsCss = readFileSync(path.join(SRC_DIR, "app/globals.css"), "utf8");
    const nativeScrollbarsCss = readFileSync(
      path.join(SRC_DIR, "app/native-scrollbars.css"),
      "utf8",
    );
    expect(globalsCss).not.toMatch(/scrollbar-width\s*:\s*none/i);
    expect(nativeScrollbarsCss).not.toMatch(/scrollbar-width\s*:\s*none/i);
    expect(nativeScrollbarsCss).toMatch(/scrollbar-width\s*:\s*thin/i);

    const layoutSource = readFileSync(path.join(SRC_DIR, "app/root-document.tsx"), "utf8");
    expect(layoutSource).not.toContain("PageScrollbar");

    const plateSource = readFileSync(
      path.join(SRC_DIR, "components/landing/hardware-effect-plate.tsx"),
      "utf8",
    );
    expect(plateSource).not.toContain("MutationObserver");
    expect(plateSource).not.toContain("EffectLayer");
    expect(plateSource).not.toContain("<canvas");
  });
});
