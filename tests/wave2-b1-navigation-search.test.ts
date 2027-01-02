import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navState = vi.hoisted(() => ({
  pathname: "/directory",
  push: vi.fn(),
  mounted: false,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navState.pathname,
  useRouter: () => ({ push: navState.push, replace: vi.fn() }),
}));

vi.mock("@/lib/mounted", () => ({
  useMounted: () => navState.mounted,
}));

import {
  buildLocaleSwitchHref,
  LanguageToggle,
  resolveLocaleSwitchAction,
  withModifiedLocaleOverride,
} from "@/components/site/language-toggle";
import { SearchEmptyState, SearchScopeStrip } from "@/components/site/search-layout";
import { LocaleProvider } from "@/lib/i18n/context";
import { toSearchField } from "@/modules/search/tokenize";
import { queryStaticTools } from "@/modules/static/client-query";
import type { StaticToolRecord } from "@/modules/static/types";

function makeToolRecord(overrides: Partial<StaticToolRecord> & { slug: string; name: string }): StaticToolRecord {
  return {
    tagline: "Local AI runtime",
    category: "inference",
    platforms: ["macos", "linux"],
    license: "MIT",
    isOpenSource: true,
    pricing: "open",
    hardware: "cpu",
    stars: 100,
    featured: false,
    verifiedAt: "2026-06-01T00:00:00.000Z",
    searchTitle: toSearchField(overrides.name, overrides.tagline ?? "Local AI runtime"),
    searchBody: toSearchField("gguf local inference"),
    ...overrides,
  };
}

describe("Wave 2 B1: language toggle query preservation", () => {
  beforeEach(() => {
    navState.pathname = "/directory";
    navState.mounted = false;
    navState.push.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds locale switch href preserving live query parameters and hash in both directions", () => {
    expect(buildLocaleSwitchHref("/directory", "?q=ollama&sort=popular", "#top", "zh")).toBe(
      "/zh/directory?q=ollama&sort=popular#top",
    );
    expect(buildLocaleSwitchHref("/zh/benchmarks/hardware", "?q=m4&mem=le64", "", "en")).toBe(
      "/benchmarks/hardware?q=m4&mem=le64",
    );
    expect(buildLocaleSwitchHref("/search", "?", "#", "zh")).toBe("/zh/search");
    expect(buildLocaleSwitchHref("", "?q=gguf", "", "zh")).toBe("/zh?q=gguf");
    expect(buildLocaleSwitchHref("/zh", "?tab=core", "#section", "en")).toBe("/?tab=core#section");
    expect(withModifiedLocaleOverride("/search?q=llama#top", "en")).toBe(
      "/search?q=llama&lang=en#top",
    );
    expect(withModifiedLocaleOverride("/?lang=zh#top", "en")).toBe("/?lang=en#top");
    expect(withModifiedLocaleOverride("/zh/search?q=llama#top", "zh")).toBe(
      "/zh/search?q=llama#top",
    );
  });

  it("keeps SSR fallback href static before mount and reflects live window search/hash once mounted", () => {
    navState.mounted = false;
    const $ssr = load(
      renderToStaticMarkup(
        createElement(
          LocaleProvider,
          { locale: "en" },
          createElement(LanguageToggle, { fallbackHref: "/directory" }),
        ),
      ),
    );
    expect($ssr("a").attr("href")).toBe("/zh/directory");

    navState.mounted = true;
    navState.pathname = "/benchmarks/core";
    vi.stubGlobal("window", {
      location: {
        pathname: "/benchmarks/core",
        search: "?mem=le24&q=qwen",
        hash: "#table",
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const $mounted = load(
      renderToStaticMarkup(
        createElement(
          LocaleProvider,
          { locale: "en" },
          createElement(LanguageToggle, { fallbackHref: "/benchmarks/core" }),
        ),
      ),
    );
    expect($mounted("a").attr("href")).toBe("/zh/benchmarks/core?mem=le24&q=qwen#table");
  });

  it("intercepts stale unmodified left clicks while preserving native behavior for modified clicks", () => {
    const staleLeftClick = resolveLocaleSwitchAction({
      renderedHref: "/zh/directory",
      liveHref: "/zh/directory?q=gguf&sort=popular",
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    });
    expect(staleLeftClick).toEqual({
      kind: "navigate",
      href: "/zh/directory?q=gguf&sort=popular",
    });

    const freshLeftClick = resolveLocaleSwitchAction({
      renderedHref: "/zh/directory?q=gguf",
      liveHref: "/zh/directory?q=gguf",
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    });
    expect(freshLeftClick).toEqual({
      kind: "passthrough",
      href: "/zh/directory?q=gguf",
    });

    for (const mod of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      const action = resolveLocaleSwitchAction({
        renderedHref: "/zh/directory",
        liveHref: "/zh/directory?q=gguf",
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        ...mod,
      });
      expect(action).toEqual({
        kind: "sync-anchor",
        href: "/zh/directory?q=gguf",
      });
    }
  });
});

describe("Wave 2 B1: directory search honors popular and newest sorts", () => {
  const tools: StaticToolRecord[] = [
    makeToolRecord({
      slug: "gguf-exact",
      name: "GGUF Tool",
      tagline: "GGUF specialist",
      stars: 500,
      verifiedAt: "2026-01-10T00:00:00.000Z",
      searchTitle: toSearchField("GGUF Tool", "GGUF specialist"),
      searchBody: toSearchField("gguf"),
    }),
    makeToolRecord({
      slug: "popular-engine",
      name: "MegaEngine",
      tagline: "Fast runtime",
      stars: 95_000,
      verifiedAt: "2026-05-01T00:00:00.000Z",
      searchTitle: toSearchField("MegaEngine", "Fast runtime"),
      searchBody: toSearchField("supports gguf quantization"),
    }),
    makeToolRecord({
      slug: "newest-engine",
      name: "FreshEngine",
      tagline: "New runtime",
      stars: 1_200,
      verifiedAt: "2026-12-20T00:00:00.000Z",
      searchTitle: toSearchField("FreshEngine", "New runtime"),
      searchBody: toSearchField("supports gguf models"),
    }),
  ];

  it("keeps relevance order for recommended, orders by stars desc for popular, and by verifiedAt desc for newest", () => {
    const recommended = queryStaticTools(tools, { q: "gguf", sort: "recommended", page: 1 });
    expect(recommended.items.map((item) => item.slug)).toEqual([
      "gguf-exact",
      "popular-engine",
      "newest-engine",
    ]);

    const popular = queryStaticTools(tools, { q: "gguf", sort: "popular", page: 1 });
    expect(popular.items.map((item) => item.slug)).toEqual([
      "popular-engine",
      "newest-engine",
      "gguf-exact",
    ]);

    const newest = queryStaticTools(tools, { q: "gguf", sort: "newest", page: 1 });
    expect(newest.items.map((item) => item.slug)).toEqual([
      "newest-engine",
      "popular-engine",
      "gguf-exact",
    ]);
  });

  it("applies popular and newest sorts even when exact-name narrowing activates", () => {
    const family: StaticToolRecord[] = [
      makeToolRecord({
        slug: "ollama",
        name: "Ollama",
        stars: 10_000,
        verifiedAt: "2026-02-01T00:00:00.000Z",
      }),
      makeToolRecord({
        slug: "ollama-gui",
        name: "Ollama GUI",
        stars: 50_000,
        verifiedAt: "2026-12-01T00:00:00.000Z",
      }),
    ];

    expect(
      queryStaticTools(family, { q: "ollama", sort: "recommended", page: 1 }).items.map((i) => i.slug),
    ).toEqual(["ollama", "ollama-gui"]);
    expect(
      queryStaticTools(family, { q: "ollama", sort: "popular", page: 1 }).items.map((i) => i.slug),
    ).toEqual(["ollama-gui", "ollama"]);
    expect(
      queryStaticTools(family, { q: "ollama", sort: "newest", page: 1 }).items.map((i) => i.slug),
    ).toEqual(["ollama-gui", "ollama"]);
  });
});

describe("Wave 2 B1: SearchScopeStrip 4th benchmarks card and SearchEmptyState actions", () => {
  it("renders 4 scope cards including Benchmarks in both EN and ZH with 4-column desktop grid", () => {
    const $en = load(renderToStaticMarkup(createElement(SearchScopeStrip, { locale: "en" })));
    expect($en("a")).toHaveLength(4);
    expect($en("div").first().attr("class")).toContain("lg:grid-cols-4");
    const enBench = $en('a[href="/benchmarks"]');
    expect(enBench).toHaveLength(1);
    expect(enBench.text()).toContain("04");
    expect(enBench.text()).toContain("Benchmarks");

    const $zh = load(renderToStaticMarkup(createElement(SearchScopeStrip, { locale: "zh" })));
    expect($zh("a")).toHaveLength(4);
    const zhBench = $zh('a[href="/zh/benchmarks"]');
    expect(zhBench).toHaveLength(1);
    expect(zhBench.text()).toContain("04");
    expect(zhBench.text()).toContain("实测榜单");
  });

  it("renders actionable Benchmarks query link and Directory link in SearchEmptyState for EN and ZH", () => {
    const $en = load(
      renderToStaticMarkup(createElement(SearchEmptyState, { query: "Qwen3 32B", locale: "en" })),
    );
    const enBenchLink = $en('a[href^="/benchmarks/models?q="]');
    expect(enBenchLink).toHaveLength(1);
    const enUrl = new URL(enBenchLink.attr("href")!, "https://evolocal.ai");
    expect(enUrl.searchParams.get("q")).toBe("Qwen3 32B");
    expect($en('a[href="/directory"]')).toHaveLength(1);

    const $zh = load(
      renderToStaticMarkup(createElement(SearchEmptyState, { query: "Qwen3-32B", locale: "zh" })),
    );
    const zhBenchLink = $zh('a[href^="/zh/benchmarks/models?q="]');
    expect(zhBenchLink).toHaveLength(1);
    const zhUrl = new URL(zhBenchLink.attr("href")!, "https://evolocal.ai");
    expect(zhUrl.searchParams.get("q")).toBe("Qwen3-32B");
    expect($zh('a[href="/zh/directory"]')).toHaveLength(1);
  });
});
