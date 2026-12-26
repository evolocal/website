import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ActiveFilters } from "@/components/site/filters";
import { SearchScopeStrip, SearchStage } from "@/components/site/search-layout";
import { hasVisibleToolMatch, ToolRow } from "@/components/site/tool-row";
import {
  createSearchDraftState,
  reconcileSearchDraft,
  recordSearchEmission,
  SearchForm,
} from "@/components/ui/search-form";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildHref, parseToolFilters, toolFiltersToParams } from "@/modules/content/filters";
import type { ToolListItem } from "@/modules/content/queries";
import { toSearchField } from "@/modules/search/tokenize";
import {
  loadStaticBlog,
  loadStaticFeed,
  loadStaticTools,
  resetStaticLoaderCacheForTests,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { queryStaticFeed, queryStaticTools, searchStaticSite } from "@/modules/static/client-query";
import type { StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

const OLLAMA_TOOL: ToolListItem = {
  slug: "ollama",
  name: "Ollama",
  tagline: "把模型下载、运行和本地 API 打包成一条命令的本地推理工具",
  category: "inference",
  platforms: ["macos", "windows", "linux"],
  license: "MIT",
  isOpenSource: true,
  pricing: "open",
  hardware: "cpu",
  stars: 120000,
  featured: true,
  verifiedAt: new Date("2026-11-01T00:00:00.000Z"),
};

const CUSTOM_RAG_TOOL: ToolListItem = {
  slug: "custom-storage-tool",
  name: "DocVault",
  tagline: "Local vector storage for desktop notes",
  category: "rag",
  platforms: ["macos", "linux"],
  license: "Apache-2.0",
  isOpenSource: true,
  pricing: "open",
  hardware: "cpu",
  stars: 500,
  featured: false,
  verifiedAt: null,
};

describe("directory search UX & parity", () => {
  it("reconciles debounced echoes without clobbering user input, while syncing external URL changes", () => {
    let state = createSearchDraftState("");
    state = { ...state, value: "olla" };
    state = recordSearchEmission(state, "olla");
    // User keeps typing before the debounced URL update echoes back.
    state = { ...state, value: "ollam" };

    const afterEcho = reconcileSearchDraft(state, "olla");
    expect(afterEcho.value).toBe("ollam");
    expect(afterEcho.syncedDefault).toBe("olla");
    expect(afterEcho.pendingEchoes).toEqual([]);
    expect(afterEcho.externalSyncCount).toBe(0);

    // Trailing space stays intact when trimmed query echoes back.
    let trailingState = createSearchDraftState("");
    trailingState = { ...trailingState, value: "ollama " };
    trailingState = recordSearchEmission(trailingState, "ollama");
    const afterTrailingEcho = reconcileSearchDraft(trailingState, "ollama");
    expect(afterTrailingEcho.value).toBe("ollama ");
    expect(afterTrailingEcho.externalSyncCount).toBe(0);

    // Clicking the query filter chip clears URL externally -> input resets to "".
    const afterChipClear = reconcileSearchDraft(afterTrailingEcho, "");
    expect(afterChipClear.value).toBe("");
    expect(afterChipClear.syncedDefault).toBe("");
    expect(afterChipClear.externalSyncCount).toBe(1);

    // Clearing immediately after an in-flight debounced emission ignores the stale echo.
    let raceState = createSearchDraftState("");
    raceState = { ...raceState, value: "a" };
    raceState = recordSearchEmission(raceState, "a");
    raceState = { ...recordSearchEmission(raceState, ""), value: "" };
    const afterStaleEcho = reconcileSearchDraft(raceState, "a");
    expect(afterStaleEcho.value).toBe("");
    expect(afterStaleEcho.pendingEchoes).toEqual([""]);
    const afterClearEcho = reconcileSearchDraft(afterStaleEcho, "");
    expect(afterClearEcho.value).toBe("");
    expect(afterClearEcho.pendingEchoes).toEqual([]);
    expect(afterClearEcho.externalSyncCount).toBe(0);

    // Duplicate emission does not bloat pendingEchoes.
    const deduped = recordSearchEmission(recordSearchEmission(createSearchDraftState(""), "gguf"), "gguf");
    expect(deduped.pendingEchoes).toEqual(["gguf"]);
  });

  it("renders SearchForm with explicit submit button, conditional clear button, and hidden params in en/zh", () => {
    const $emptyEn = load(
      renderToStaticMarkup(
        createElement(SearchForm, {
          action: "/directory",
          defaultValue: "",
          locale: "en",
          hiddenParams: { category: "inference" },
        }),
      ),
    );
    expect($emptyEn('form[role="search"]').attr("action")).toBe("/directory");
    expect($emptyEn('input[type="hidden"][name="category"]').attr("value")).toBe("inference");
    expect($emptyEn('input[name="q"]').attr("value")).toBe("");
    expect($emptyEn('button[type="submit"]').text().trim()).toBe(getCommonMessages("en").searchForm.submit);
    expect($emptyEn('button[type="button"]')).toHaveLength(0);

    const $filledZh = load(
      renderToStaticMarkup(
        createElement(SearchForm, {
          action: "/zh/directory",
          defaultValue: "ollama",
          locale: "zh",
        }),
      ),
    );
    const zhSearch = getCommonMessages("zh").searchForm;
    expect($filledZh('input[name="q"]').attr("value")).toBe("ollama");
    expect($filledZh('button[type="submit"]').text().trim()).toBe(zhSearch.submit);
    const clearBtn = $filledZh('button[type="button"]');
    expect(clearBtn).toHaveLength(1);
    expect(clearBtn.attr("aria-label")).toBe(zhSearch.clear);
    expect(clearBtn.attr("title")).toBe(zhSearch.clear);
  });

  it("detects visible name/tagline matches vs details-only matches across en/zh and avoids mid-word false positives", () => {
    // Visible name prefix match
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "oll", "zh")).toBe(true);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "OLLAMA", "en")).toBe(true);

    // Visible Chinese tagline match (bigram and trailing single CJK char)
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "推理", "zh")).toBe(true);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "具", "zh")).toBe(true);

    // Visible English overlay tagline match vs details-only match
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "runtime", "en")).toBe(true);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "GGUF", "en")).toBe(false);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "量化", "zh")).toBe(false);

    // Latin mid-word substring ("rag" in "storage") must not count as a visible token match
    expect(hasVisibleToolMatch(CUSTOM_RAG_TOOL, "rag", "en")).toBe(false);
    expect(hasVisibleToolMatch(CUSTOM_RAG_TOOL, "storage", "en")).toBe(true);

    // Multi-word OR query: any visible token match suppresses details-only hint
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "ollama gguf", "en")).toBe(true);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "gguf quantization", "en")).toBe(false);

    // Empty or non-tokenizable queries should not trigger details-only hints
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "", "en")).toBe(true);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "   ", "zh")).toBe(true);
    expect(hasVisibleToolMatch(OLLAMA_TOOL, "!!!", "en")).toBe(true);
  });

  it("renders ToolRow matchHint as an inline span inside ListRow paragraph without nested <p>", () => {
    const htmlWithHint = renderToStaticMarkup(
      createElement(ToolRow, {
        tool: OLLAMA_TOOL,
        locale: "zh",
        matchHint: getContentMessages("zh").directory.matchedInDetails,
      }),
    );
    const $ = load(htmlWithHint);
    expect($("p p")).toHaveLength(0);
    expect($("p div")).toHaveLength(0);
    expect($("p span").text()).toContain("详情说明匹配");

    const htmlWithoutHint = renderToStaticMarkup(
      createElement(ToolRow, {
        tool: OLLAMA_TOOL,
        locale: "en",
      }),
    );
    const $plain = load(htmlWithoutHint);
    expect($plain("p p")).toHaveLength(0);
    expect($plain("p").text()).not.toContain(getContentMessages("en").directory.matchedInDetails);
  });

  it("integrates static query matching with details-only hint detection and query filter chips", () => {
    const records: StaticToolRecord[] = [
      {
        ...OLLAMA_TOOL,
        verifiedAt: OLLAMA_TOOL.verifiedAt?.toISOString() ?? null,
        searchTitle: toSearchField(OLLAMA_TOOL.name, OLLAMA_TOOL.tagline, "Local runtime"),
        searchBody: toSearchField("wraps llama.cpp for GGUF models and quantization", "支持 GGUF 量化"),
      },
      {
        slug: "llama-cpp",
        name: "llama.cpp",
        tagline: "支持 GGUF 量化模型的 C/C++ 推理引擎",
        category: "inference",
        platforms: ["macos", "windows", "linux"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "cpu",
        stars: 80000,
        featured: true,
        verifiedAt: "2026-11-26T00:00:00.000Z",
        searchTitle: toSearchField("llama.cpp", "支持 GGUF 量化模型的 C/C++ 推理引擎", "GGUF models"),
        searchBody: toSearchField("quantized GGUF inference"),
      },
    ];

    const filters = parseToolFilters({ q: "GGUF", category: "inference", page: "2" });
    const result = queryStaticTools(records, { ...filters, page: 1 });
    expect(result.total).toBe(2);

    const bySlug = new Map(result.items.map((item) => [item.slug, hasVisibleToolMatch(item, filters.q, "en")]));
    expect(bySlug.get("llama-cpp")).toBe(true);
    expect(bySlug.get("ollama")).toBe(false);

    // Query chip clears q and resets page while preserving other filters.
    const base = toolFiltersToParams(filters);
    const clearQ: Record<string, string | number | undefined> = { ...base, page: undefined };
    delete clearQ.q;
    const clearQHref = buildHref("/zh/directory", clearQ);
    expect(clearQHref).toBe("/zh/directory?category=inference");

    const $chipsZh = load(
      renderToStaticMarkup(
        createElement(ActiveFilters, {
          locale: "zh",
          chips: [
            {
              key: "q",
              label: `${getContentMessages("zh").directory.queryChipTitle}：${filters.q}`,
              href: clearQHref,
            },
          ],
        }),
      ),
    );
    expect($chipsZh("a").attr("href")).toBe("/zh/directory?category=inference");
    expect($chipsZh("a").text()).toContain("关键词：GGUF");

    const $chipsEn = load(
      renderToStaticMarkup(
        createElement(ActiveFilters, {
          locale: "en",
          chips: [
            {
              key: "q",
              label: `${getContentMessages("en").directory.queryChipTitle}: ${filters.q}`,
              href: buildHref("/directory", clearQ),
            },
          ],
        }),
      ),
    );
    expect($chipsEn("a").attr("href")).toBe("/directory?category=inference");
    expect($chipsEn("a").text()).toContain("Query: GGUF");
  });

  it("wires debounced live search into StaticSearchView, SearchPage, and DirectoryPage and renders SearchStage states", () => {
    const staticSearchSrc = readFileSync(
      path.resolve(process.cwd(), "src/components/site/static-search-view.tsx"),
      "utf8",
    );
    expect(staticSearchSrc).toContain("debounceMs={200}");
    expect(staticSearchSrc).toContain("onDebouncedQuery=");

    const searchPageSrc = readFileSync(path.resolve(process.cwd(), "src/views/search-page.tsx"), "utf8");
    expect(searchPageSrc).toContain("<LiveSearchForm");

    const directoryPageSrc = readFileSync(path.resolve(process.cwd(), "src/views/directory-page.tsx"), "utf8");
    expect(directoryPageSrc).toContain("<LiveSearchForm");

    const $lg = load(
      renderToStaticMarkup(
        createElement(SearchForm, {
          action: "/zh/search",
          size: "lg",
          locale: "zh",
        }),
      ),
    );
    expect($lg('input[name="q"]').attr("class")).toContain("h-12");
    expect($lg('button[type="submit"]').attr("class")).toContain("h-12");

    const $idle = load(
      renderToStaticMarkup(
        createElement(
          "div",
          null,
          createElement(SearchStage, { locale: "zh", counts: null }, createElement("span", null, "form")),
          createElement(SearchScopeStrip, { locale: "zh" }),
        ),
      ),
    );
    expect($idle("a[href='/zh/search?q=ollama']")).toHaveLength(1);
    expect($idle("a[href='/zh/directory']")).toHaveLength(1);
    expect($idle("a[href='/zh/blog']")).toHaveLength(1);
    expect($idle("a[href='/zh/feed']")).toHaveLength(1);

    const $hits = load(
      renderToStaticMarkup(
        createElement(
          SearchStage,
          { locale: "zh", counts: { tools: 4, posts: 2, items: 0 } },
          createElement("span", null, "form"),
        ),
      ),
    );
    expect($hits.text()).toContain("共命中 6 项");
    expect($hits('a[href="#search-tools"]')).toHaveLength(1);
    expect($hits('a[href="#search-blog"]')).toHaveLength(1);
    expect($hits('a[href="#search-feed"]')).toHaveLength(0);
  });

  it("validates static client-loader payloads, attaches AbortSignal, clears cache on failure, and avoids prototype collisions", async () => {
    resetStaticLoaderCacheForTests();
    const observedSignals: Array<AbortSignal | null | undefined> = [];
    let toolCalls = 0;
    let blogCalls = 0;
    let feedCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        observedSignals.push(init?.signal);
        const url = String(input);
        if (url === "/data/tools.json") {
          toolCalls += 1;
          if (toolCalls === 1) {
            return new Response(JSON.stringify({ error: "maintenance" }), { status: 200 });
          }
          return new Response(JSON.stringify({ tools: [{ slug: "ok" }], facets: {} }), { status: 200 });
        }
        if (url === "/data/blog.json") {
          blogCalls += 1;
          if (blogCalls === 1) {
            return new Response(JSON.stringify({ posts: "not-an-array" }), { status: 200 });
          }
          return new Response(JSON.stringify({ posts: [{ slug: "post-1" }] }), { status: 200 });
        }
        if (url === "/data/feed.json") {
          feedCalls += 1;
          if (feedCalls === 1) {
            return new Response(JSON.stringify({}), { status: 200 });
          }
          return new Response(JSON.stringify({ items: [{ id: 1 }], facets: { types: {}, sources: [] } }), {
            status: 200,
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    await expect(loadStaticTools()).rejects.toThrow(/Invalid static data payload/);
    const tools = await loadStaticTools();
    expect(tools.tools).toHaveLength(1);
    expect(await loadStaticTools()).toBe(tools);
    expect(toolCalls).toBe(2);

    await expect(loadStaticBlog("toString" as unknown as "en")).rejects.toThrow(/Invalid static data payload/);
    const blog = await loadStaticBlog("en");
    expect(blog.posts).toHaveLength(1);
    expect(await loadStaticBlog("en")).toBe(blog);
    expect(blogCalls).toBe(2);

    await expect(loadStaticFeed()).rejects.toThrow(/Invalid static data payload/);
    const feed = await loadStaticFeed();
    expect(feed.items).toHaveLength(1);
    expect(await loadStaticFeed()).toBe(feed);
    expect(feedCalls).toBe(2);

    expect(observedSignals.length).toBe(6);
    for (const sig of observedSignals) {
      expect(sig).toBeInstanceOf(AbortSignal);
    }

    const paramsRecord = searchParamsToRecord(
      new URLSearchParams("toString=hello&constructor=world&valueOf=1&__proto__=safe&q=ok&q=second"),
    );
    expect(Object.getPrototypeOf(paramsRecord)).toBeNull();
    expect(paramsRecord.toString).toBe("hello");
    expect(paramsRecord.constructor).toBe("world");
    expect(paramsRecord.valueOf).toBe("1");
    expect(paramsRecord["__proto__"]).toBe("safe");
    expect(paramsRecord.q).toBe("ok");
  });

  it("aborts hanging static fetches after bounded timeout and allows subsequent retry to recover", async () => {
    resetStaticLoaderCacheForTests();
    vi.useFakeTimers();
    let attempt = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        attempt += 1;
        if (attempt === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }
        return Promise.resolve(
          new Response(JSON.stringify({ tools: [{ slug: "recovered" }], facets: {} }), {
            status: 200,
          }),
        );
      }),
    );

    try {
      const pending = loadStaticTools();
      const rejection = expect(pending).rejects.toThrow(/Aborted/);
      await vi.advanceTimersByTimeAsync(15_000);
      await rejection;

      const recovered = await loadStaticTools();
      expect(recovered.tools).toEqual([{ slug: "recovered" }]);
      expect(attempt).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clamps non-positive pages, returns empty on unparseable non-empty q, and sorts mixed-timezone ISO dates accurately", () => {
    const tools: StaticToolRecord[] = [
      {
        slug: "t1",
        name: "Alpha",
        tagline: "alpha",
        category: "chat",
        platforms: ["macos"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "cpu",
        stars: 100,
        featured: false,
        verifiedAt: "2026-01-01T12:00:00+08:00", // 04:00Z (earlier)
        searchTitle: "alpha",
        searchBody: "alpha tool",
      },
      {
        slug: "t2",
        name: "Beta",
        tagline: "beta",
        category: "chat",
        platforms: ["macos"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "cpu",
        stars: 100,
        featured: false,
        verifiedAt: "2026-01-01T06:00:00Z", // 06:00Z (later)
        searchTitle: "beta",
        searchBody: "beta tool",
      },
      {
        slug: "t3",
        name: "Gamma",
        tagline: "gamma",
        category: "chat",
        platforms: ["macos"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "cpu",
        stars: 50,
        featured: false,
        verifiedAt: "not-a-date",
        searchTitle: "gamma",
        searchBody: "gamma tool",
      },
      {
        slug: "t4",
        name: "Delta",
        tagline: "delta",
        category: "chat",
        platforms: ["macos"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "cpu",
        stars: 10,
        featured: false,
        verifiedAt: null,
        searchTitle: "delta",
        searchBody: "delta tool",
      },
    ];

    const page1 = queryStaticTools(tools, { q: "", sort: "popular", page: 1 }, 2);
    for (const badPage of [0, -1, -5, Number.NaN]) {
      const clamped = queryStaticTools(tools, { q: "", sort: "popular", page: badPage }, 2);
      expect(clamped.items.map((i) => i.slug)).toEqual(page1.items.map((i) => i.slug));
    }

    for (const unparseable of ["x", "!!!", "的"]) {
      const res = queryStaticTools(tools, { q: unparseable, sort: "popular", page: 1 }, 10);
      expect(res).toEqual({ items: [], total: 0 });
    }
    expect(queryStaticTools(tools, { q: "   ", sort: "popular", page: 1 }, 10).total).toBe(4);

    const newest = queryStaticTools(tools, { q: "", sort: "newest", page: 1 }, 10);
    expect(newest.items.map((i) => i.slug)).toEqual(["t2", "t1", "t3", "t4"]);

    const feed: StaticFeedRecord[] = [
      {
        id: 1,
        sourceId: 1,
        url: "https://example.com/1",
        title: "Older UTC+8",
        titleZh: null,
        excerpt: "alpha",
        summaryZh: null,
        author: null,
        publishedAt: "2026-01-01T12:00:00+08:00", // 04:00Z
        itemType: "release",
        score: 1,
        isFeatured: false,
        sourceName: "Src",
        sourceTrust: "official",
        searchTitle: "alpha",
        searchBody: "alpha",
      },
      {
        id: 2,
        sourceId: 1,
        url: "https://example.com/2",
        title: "Newer UTC",
        titleZh: null,
        excerpt: "alpha",
        summaryZh: null,
        author: null,
        publishedAt: "2026-01-01T06:00:00Z", // 06:00Z
        itemType: "release",
        score: 2,
        isFeatured: false,
        sourceName: "Src",
        sourceTrust: "official",
        searchTitle: "alpha",
        searchBody: "alpha",
      },
      {
        id: 3,
        sourceId: 1,
        url: "https://example.com/3",
        title: "Oldest",
        titleZh: null,
        excerpt: "alpha",
        summaryZh: null,
        author: null,
        publishedAt: "2025-12-31T00:00:00Z",
        itemType: "release",
        score: 3,
        isFeatured: false,
        sourceName: "Src",
        sourceTrust: "official",
        searchTitle: "alpha",
        searchBody: "alpha",
      },
    ];

    const feedPage1 = queryStaticFeed(feed, { sort: "latest", page: 1 }, 2);
    expect(feedPage1.items.map((i) => i.id)).toEqual([2, 1]);
    expect(queryStaticFeed(feed, { sort: "latest", page: -1 }, 2).items.map((i) => i.id)).toEqual([2, 1]);
    expect(queryStaticFeed(feed, { sort: "latest", page: 0 }, 2).items.map((i) => i.id)).toEqual([2, 1]);

    const sitePage1 = searchStaticSite({ tools, feed }, { q: "alpha", page: 1 }, 2);
    const siteNegPage = searchStaticSite({ tools, feed }, { q: "alpha", page: -1 }, 2);
    expect(siteNegPage.items.map((i) => i.id)).toEqual(sitePage1.items.map((i) => i.id));
  });
});

afterEach(() => {
  resetStaticLoaderCacheForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
