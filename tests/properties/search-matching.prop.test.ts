import { PgDialect } from "drizzle-orm/pg-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { scoreBlogRecord } from "@/modules/blog/store";
import { toolContentValues } from "@/modules/content/content-values";
import {
  FEED_ITEM_TYPES, FEED_SORTS, HARDWARE_TIERS, PAGE_SIZE, PLATFORMS, PRICING_MODELS,
  SEARCH_LIMITS, SOURCE_TRUST_LEVELS, TOOL_CATEGORY_IDS, TOOL_SORTS, type ToolCategoryId,
} from "@/modules/content/contracts";
import type { FeedFilters, ToolFilters } from "@/modules/content/filters";
import type { ToolInput } from "@/modules/content/schemas";
import { getToolEnOverlay, listToolEnOverlaySlugs } from "@/modules/i18n/catalog";
import { parseQuery } from "@/modules/search/relevance";
import { toolOrder, toolWhere } from "@/modules/search/search-queries";
import {
  MAX_QUERY_TOKENS, buildTsqueryFromGroups, mergeSearchFields, normalizeQueryText,
  queryTokenGroups, scoreSearchRecord, toSearchField, tokenize,
} from "@/modules/search/tokenize";
import {
  STATIC_PAGE_SIZE, queryStaticFeed, queryStaticTools, scoreStaticRecord, searchStaticSite,
} from "@/modules/static/client-query";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

const VOCAB = [
  "ollama", "vllm", "llama", "gguf", "qwen", "mlx", "whisper", "推理", "量化", "本地", "部署", "显存", "模型",
] as const;

const arbIsoDate = fc
  .integer({ min: Date.UTC(2024, 0, 1), max: Date.UTC(2026, 11, 31) })
  .map((ms) => new Date(ms).toISOString());

const arbSearchField = fc
  .array(fc.constantFrom(...VOCAB), { maxLength: 6 })
  .map((words) => toSearchField(words.join(" ")));

function arbIndexedList<T>(maxLength: number, makeItem: (index: number) => fc.Arbitrary<T>): fc.Arbitrary<T[]> {
  return fc
    .integer({ min: 0, max: maxLength })
    .chain((len) => fc.tuple(...Array.from({ length: len }, (_, i) => makeItem(i))));
}

function makeTool(overrides: Partial<StaticToolRecord> & Pick<StaticToolRecord, "slug" | "name">): StaticToolRecord {
  return {
    tagline: "Local AI tool", category: "inference", platforms: ["linux"], license: "MIT",
    isOpenSource: true, pricing: "open", hardware: "gpu", stars: 100, featured: false,
    verifiedAt: null, searchTitle: "", searchBody: "", ...overrides,
  };
}

const arbStaticToolRecord = (slug: string, extraBody = ""): fc.Arbitrary<StaticToolRecord> =>
  fc
    .record({
      name: fc.constantFrom(`Tool ${slug}`, `App ${slug}`, `Engine ${slug}`),
      category: fc.constantFrom(...TOOL_CATEGORY_IDS),
      platforms: fc.subarray([...PLATFORMS], { minLength: 1 }),
      isOpenSource: fc.boolean(),
      pricing: fc.constantFrom(...PRICING_MODELS),
      hardware: fc.constantFrom(...HARDWARE_TIERS),
      stars: fc.option(fc.integer({ min: 0, max: 200_000 }), { nil: null }),
      featured: fc.boolean(),
      verifiedAt: fc.option(arbIsoDate, { nil: null }),
      searchTitle: arbSearchField,
      searchBody: extraBody ? arbSearchField.map((s) => mergeSearchFields(s, extraBody)) : arbSearchField,
    })
    .map((r) => makeTool({ slug, ...r }));

const arbStaticFeedRecord = (id: number, extraBody = ""): fc.Arbitrary<StaticFeedRecord> =>
  fc
    .record({
      sourceId: fc.integer({ min: 1, max: 6 }),
      publishedAt: fc.option(arbIsoDate, { nil: null }),
      itemType: fc.constantFrom(...FEED_ITEM_TYPES),
      score: fc.integer({ min: 0, max: 100 }),
      isFeatured: fc.boolean(),
      sourceTrust: fc.constantFrom(...SOURCE_TRUST_LEVELS),
      searchTitle: arbSearchField,
      searchBody: extraBody ? arbSearchField.map((s) => mergeSearchFields(s, extraBody)) : arbSearchField,
    })
    .map((r): StaticFeedRecord => ({
      id, url: `https://example.test/feed/${id}`, title: `Feed ${id}`, titleZh: null,
      excerpt: "Local AI update", summaryZh: null, author: "alice", sourceName: "Test Source", ...r,
    }));

const arbStaticBlogRecord = (index: number, extraBody = ""): fc.Arbitrary<StaticBlogRecord> =>
  fc
    .record({
      publishedAt: arbIsoDate,
      searchTitle: arbSearchField,
      searchBody: extraBody ? arbSearchField.map((s) => mergeSearchFields(s, extraBody)) : arbSearchField,
    })
    .map((r): StaticBlogRecord => ({
      slug: `post-${index}`, issueNumber: index + 1, title: `Post ${index}`, description: "Description",
      summary: "Summary", author: "editor", tags: ["local-ai"], updatedAt: r.publishedAt, readingMinutes: 5, ...r,
    }));

const arbToolFilters = fc.record<ToolFilters>({
  q: fc.oneof(fc.constant(""), fc.constantFrom(...VOCAB), fc.tuple(fc.constantFrom(...VOCAB), fc.constantFrom(...VOCAB)).map(([a, b]) => `${a} ${b}`)),
  category: fc.option(fc.constantFrom(...TOOL_CATEGORY_IDS), { nil: undefined }),
  platform: fc.option(fc.constantFrom(...PLATFORMS), { nil: undefined }),
  pricing: fc.option(fc.constantFrom(...PRICING_MODELS), { nil: undefined }),
  hardware: fc.option(fc.constantFrom(...HARDWARE_TIERS), { nil: undefined }),
  open: fc.option(fc.constantFrom("true" as const, "false" as const), { nil: undefined }),
  sort: fc.constantFrom(...TOOL_SORTS),
  page: fc.integer({ min: 1, max: 10 }),
});

const arbFeedFilters = fc.record<FeedFilters>({
  source: fc.option(fc.integer({ min: 1, max: 6 }), { nil: undefined }),
  type: fc.option(fc.constantFrom(...FEED_ITEM_TYPES), { nil: undefined }),
  sort: fc.constantFrom(...FEED_SORTS),
  page: fc.integer({ min: 1, max: 10 }),
});

describe("WEB-2-01: static_query_pagination_and_search_cap_parity", () => {
  it("shares PAGE_SIZE directly via STATIC_PAGE_SIZE", () => {
    expect(STATIC_PAGE_SIZE).toEqual(PAGE_SIZE);
    expect(STATIC_PAGE_SIZE).toBe(PAGE_SIZE);
  });

  it("paginates queryStaticTools and queryStaticFeed consistently across arbitrary filters and page sizes", () => {
    fc.assert(
      fc.property(
        arbIndexedList(60, (i) => arbStaticToolRecord(`tool-${i}`)),
        arbToolFilters,
        fc.integer({ min: 1, max: 30 }),
        (tools, filters, pageSize) => {
          const full = queryStaticTools(tools, { ...filters, page: 1 }, Math.max(1, tools.length));
          const paged = queryStaticTools(tools, filters, pageSize);
          const clampedPage = Math.min(Math.max(1, filters.page), Math.max(1, Math.ceil(full.total / pageSize)));
          const offset = (clampedPage - 1) * pageSize;

          expect(paged.items.length).toBeLessThanOrEqual(pageSize);
          expect(paged.total).toBe(full.total);
          expect(paged.page).toBe(clampedPage);
          expect(paged.items).toEqual(full.items.slice(offset, offset + pageSize));

          if (queryTokenGroups(filters.q).length === 0) {
            const expectedCount = tools.filter(
              (t) => (!filters.category || t.category === filters.category) && (!filters.platform || t.platforms.includes(filters.platform)) && (!filters.pricing || t.pricing === filters.pricing) && (!filters.hardware || t.hardware === filters.hardware) && (!filters.open || t.isOpenSource === (filters.open === "true")),
            ).length;
            expect(paged.total).toBe(expectedCount);
          }

          const defPaged = queryStaticTools(tools, filters);
          const defPage = Math.min(Math.max(1, filters.page), Math.max(1, Math.ceil(full.total / PAGE_SIZE.tools)));
          const defOffset = (defPage - 1) * PAGE_SIZE.tools;
          expect(defPaged.items.length).toBeLessThanOrEqual(PAGE_SIZE.tools);
          expect(defPaged.items).toEqual(full.items.slice(defOffset, defOffset + PAGE_SIZE.tools));
        },
      ),
    );

    fc.assert(
      fc.property(
        arbIndexedList(60, (i) => arbStaticFeedRecord(i + 1)),
        arbFeedFilters,
        fc.integer({ min: 1, max: 30 }),
        (feed, filters, pageSize) => {
          const full = queryStaticFeed(feed, { ...filters, page: 1 }, Math.max(1, feed.length));
          const paged = queryStaticFeed(feed, filters, pageSize);
          const clampedPage = Math.min(Math.max(1, filters.page), Math.max(1, Math.ceil(full.total / pageSize)));
          const offset = (clampedPage - 1) * pageSize;
          const expectedCount = feed.filter(
            (item) =>
              (!filters.source || item.sourceId === filters.source) &&
              (!filters.type || item.itemType === filters.type),
          ).length;

          expect(paged.items.length).toBeLessThanOrEqual(pageSize);
          expect(paged.total).toBe(expectedCount);
          expect(paged.page).toBe(clampedPage);
          expect(paged.items).toEqual(full.items.slice(offset, offset + pageSize));

          const defPaged = queryStaticFeed(feed, filters);
          const defPage = Math.min(Math.max(1, filters.page), Math.max(1, Math.ceil(full.total / PAGE_SIZE.feed)));
          const defOffset = (defPage - 1) * PAGE_SIZE.feed;
          expect(defPaged.items.length).toBeLessThanOrEqual(PAGE_SIZE.feed);
          expect(defPaged.items).toEqual(full.items.slice(defOffset, defOffset + PAGE_SIZE.feed));
        },
      ),
    );
  });

  it("enforces SEARCH_LIMITS and STATIC_PAGE_SIZE.searchItems caps in searchStaticSite", () => {
    const arbDenseDataset = fc.record({
      tools: arbIndexedList(20, (i) => arbStaticToolRecord(`dense-tool-${i}`, "ollama 量化")),
      posts: arbIndexedList(16, (i) => arbStaticBlogRecord(i, "ollama 量化")),
      feed: arbIndexedList(32, (i) => arbStaticFeedRecord(i + 1, "ollama 量化")),
    });

    fc.assert(
      fc.property(
        arbDenseDataset,
        fc.oneof(fc.constant(""), fc.constant("   "), fc.constant("ollama"), fc.constantFrom(...VOCAB)),
        fc.integer({ min: 1, max: 6 }),
        (dataset, q, page) => {
          const result = searchStaticSite(dataset, { q, page });
          const groups = queryTokenGroups(q);

          expect(result.tools.length).toBeLessThanOrEqual(SEARCH_LIMITS.tools);
          expect(result.posts.length).toBeLessThanOrEqual(SEARCH_LIMITS.posts);
          expect(result.items.length).toBeLessThanOrEqual(STATIC_PAGE_SIZE.searchItems);

          if (groups.length === 0) {
            expect(result).toMatchObject({ query: q, tools: [], posts: [], items: [], itemTotal: 0, page: 1 });
            return;
          }

          const matchedPosts = dataset.posts.filter((p) => scoreSearchRecord(p, groups) > 0);
          const matchedFeed = dataset.feed.filter((f) => scoreSearchRecord(f, groups) > 0);
          const fullTools = queryStaticTools(dataset.tools, { q, sort: "recommended", page: 1 }, Math.max(1, dataset.tools.length));
          const fullSite = searchStaticSite(dataset, { q, page: 1 }, Math.max(1, dataset.feed.length));
          const clampedPage = Math.min(Math.max(1, page), Math.max(1, Math.ceil(matchedFeed.length / STATIC_PAGE_SIZE.searchItems)));
          const offset = (clampedPage - 1) * STATIC_PAGE_SIZE.searchItems;

          expect(result.tools).toEqual(fullTools.items.slice(0, SEARCH_LIMITS.tools));
          expect(result.toolTotal).toBe(fullTools.total);
          expect(result.posts.length).toBe(Math.min(matchedPosts.length, SEARCH_LIMITS.posts));
          expect(result.postTotal).toBe(matchedPosts.length);
          expect(result.itemTotal).toBe(matchedFeed.length);
          expect(result.items).toEqual(fullSite.items.slice(offset, offset + STATIC_PAGE_SIZE.searchItems));
        },
      ),
    );
  });
});

describe("WEB-54-01: search_multi_term_and_groups_and_deduplicated_scoring", () => {
  const arbQueryPiece = fc.oneof(
    fc.constantFrom(
      "vLLM", "ollama", "GGUF", "llama.cpp", "a", "的", "了", "本地部署",
      "端侧大模型推理量化引擎测试超长中文词", "   ", "!!!", "本地 部署 本地", "寄居蟹 寄居蟹",
      "量化 模型 推理 引擎 显存 内存 端侧 本地 开源 免费 速度 性能 基准 测试",
    ),
    fc.stringMatching(/^[A-Za-z0-9]{1,8}$/),
  );
  const arbMixedQuery = fc.array(arbQueryPiece, { maxLength: 6 }).map((parts) => parts.join(" "));

  it("caps token budget, deduplicates groups, compiles AND-of-OR tsquery, and scores uniformly without double-counting", () => {
    const tokenPool = ["vllm", "vllmserver", "ollama", "gguf", "本地", "地部", "部署", "量化", "推理", "模型"];
    const arbField = fc
      .array(fc.constantFrom(...tokenPool), { maxLength: 7 })
      .map((words) => [...new Set(words)].join(" "));
    const arbRecord = fc.record({ searchTitle: arbField, searchBody: arbField });

    fc.assert(
      fc.property(arbMixedQuery, arbRecord, (query, record) => {
        const groups = queryTokenGroups(query);
        expect(groups.reduce((sum, g) => sum + g.length, 0)).toBeLessThanOrEqual(MAX_QUERY_TOKENS);
        expect(new Set(groups.map((g) => g.join("\0"))).size).toBe(groups.length);
        for (const group of groups) {
          expect(group.length).toBeGreaterThan(0);
          expect(new Set(group).size).toBe(group.length);
        }

        const tsquery = buildTsqueryFromGroups(groups);
        const parsed = parseQuery(query);
        const score = scoreSearchRecord(record, groups);
        expect(scoreStaticRecord(record, groups)).toBe(score);
        expect(scoreBlogRecord(record, groups)).toBe(score);

        if (groups.length === 0) {
          expect(tsquery).toBeNull();
          expect(parsed).toBeNull();
          expect(score).toBe(0);
          return;
        }

        const clauses = tsquery!.split(" & ");
        expect(clauses).toHaveLength(groups.length);
        groups.forEach((group, idx) => {
          expect(clauses[idx]).toBe(
            group.length === 1 ? `${group[0]}:*` : `(${group.map((t) => `${t}:*`).join(" | ")})`,
          );
        });
        expect(parsed).toEqual({ raw: normalizeQueryText(query), tokens: [...new Set(groups.flat())], groups, tsquery });

        const titleWords = record.searchTitle ? record.searchTitle.split(" ") : [];
        const bodyWords = record.searchBody ? record.searchBody.split(" ") : [];
        const hasHit = (words: string[], tok: string) => words.some((w) => w.startsWith(tok));
        if (!groups.every((g) => g.some((t) => hasHit(titleWords, t) || hasHit(bodyWords, t)))) {
          expect(score).toBe(0);
          return;
        }

        const uniqueTokens = [...new Set(groups.flat())];
        const titleHits = uniqueTokens.filter((t) => hasHit(titleWords, t)).length;
        const anyHits = uniqueTokens.filter((t) => hasHit(titleWords, t) || hasHit(bodyWords, t)).length;
        expect(score).toBeGreaterThan(0);
        expect(score).toBeLessThanOrEqual(3 * uniqueTokens.length);
        expect(score).toBe(titleHits * 2 + anyHits);
        expect(scoreSearchRecord(record, [...groups, groups[0]!])).toBe(score);
      }),
    );

    const loneSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const arbAstralText = fc
      .array(fc.constantFrom("𠮷", "𠀀", "𪚥", "𪛕", "野", "推", "理", "İ", "a", " "), { maxLength: 12 })
      .map((parts) => parts.join(""));

    fc.assert(
      fc.property(arbAstralText, (text) => {
        for (const tok of tokenize(text)) {
          expect(loneSurrogateRe.test(tok)).toBe(false);
        }
      }),
    );
  });
});

describe("WEB-54-02: exact_tool_name_narrowing_scoped_and_ranked_first", () => {
  const STEMS = ["ollama", "vllm", "whisper", "deepseek", "executetorch", "sd-webui-forge"] as const;
  const DISTRACTOR_SLUGS = ["alpha-hub", "beta-kit", "gamma-box", "delta-ui", "epsilon-cli", "zeta-lab"] as const;
  const dialect = new PgDialect();

  it("narrows to exact + name-family matches ranked exact-first when in scope, and falls back when out of scope", () => {
    const arbScenario = fc
      .tuple(
        fc.constantFrom(...STEMS),
        fc.constantFrom(...TOOL_CATEGORY_IDS),
        fc.constantFrom(...TOOL_CATEGORY_IDS),
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 1, max: 5 }),
        fc.constantFrom("lower", "upper", "padded", "nfkc"),
      )
      .filter(([, inCat, outCat]) => inCat !== outCat);

    fc.assert(
      fc.property(
        arbScenario,
        ([stem, inCat, outCat, matchBySlugOnly, emptySearchIndex, derivCount, distractorCount, qStyle]) => {
          const isNfkcName = qStyle === "nfkc" && !matchBySlugOnly;
          const exactName = matchBySlugOnly ? "Unrelated Display Label" : isNfkcName ? `${stem}（指南）` : stem.toUpperCase();
          const query = isNfkcName
            ? `${stem}(指南)`
            : qStyle === "upper"
              ? stem.toUpperCase()
              : qStyle === "padded"
                ? `  ${stem.toUpperCase()}  `
                : stem;

          const exactTool = makeTool({
            slug: stem, name: exactName, category: inCat, stars: 10,
            searchTitle: emptySearchIndex ? "" : toSearchField(exactName),
            searchBody: emptySearchIndex ? "" : toSearchField(exactName),
          });
          const derivatives = isNfkcName
            ? []
            : Array.from({ length: derivCount }, (_, i) =>
                makeTool({
                  slug: `faster-${stem}-${i}`, name: `Faster ${stem} ${i}`, category: inCat,
                  stars: 90_000 + i * 1000, searchTitle: toSearchField(`Faster ${stem} ${i}`),
                  searchBody: toSearchField(stem, "推理"),
                }),
              );
          const makeDistractor = (suffix: string, category: ToolCategoryId, starsBase: number, i: number) =>
            makeTool({
              slug: `${DISTRACTOR_SLUGS[i]}-${suffix}`, name: `Distractor ${suffix} ${i}`, category,
              stars: starsBase + i * 1000, searchTitle: toSearchField(`Distractor ${suffix} ${i}`),
              searchBody: toSearchField(exactName, stem, "compatible backend"),
            });
          const inScopeDistractors = Array.from({ length: distractorCount }, (_, i) =>
            makeDistractor("in", inCat, 150_000, i),
          );
          const outScopeDistractors = Array.from({ length: distractorCount }, (_, i) =>
            makeDistractor("out", outCat, 120_000, i),
          );

          const catalog = [...inScopeDistractors, ...derivatives, ...outScopeDistractors, exactTool];
          const distractorSlugs = new Set([...inScopeDistractors, ...outScopeDistractors].map((d) => d.slug));

          const dirAll = queryStaticTools(catalog, { q: query, sort: "recommended", page: 1 }, catalog.length);
          const dirInScope = queryStaticTools(catalog, { q: query, category: inCat, sort: "recommended", page: 1 }, catalog.length);
          const site = searchStaticSite({ tools: catalog, feed: [] }, { q: query, page: 1 });

          for (const items of [dirAll.items, dirInScope.items, site.tools]) {
            expect(items[0]?.slug).toBe(exactTool.slug);
            expect(items.some((item) => distractorSlugs.has(item.slug))).toBe(false);
          }

          const dirOutScope = queryStaticTools(catalog, { q: query, category: outCat, sort: "recommended", page: 1 }, catalog.length);
          expect(dirOutScope.total).toBe(outScopeDistractors.length);
          expect(new Set(dirOutScope.items.map((item) => item.slug))).toEqual(new Set(outScopeDistractors.map((d) => d.slug)));
        },
      ),
    );
  });

  it("compiles scoped exact-match narrowing in toolWhere and exact-first ordering in toolOrder", () => {
    fc.assert(
      fc.property(arbToolFilters, fc.constantFrom(...STEMS), (filters, stem) => {
        const parsed = parseQuery(stem)!;
        const compiledWhere = dialect.sqlToQuery(toolWhere({ ...filters, q: stem }, parsed)!);
        expect(compiledWhere.sql).toContain("exists (select 1 from tools named where");
        expect(compiledWhere.params).toContain(parsed.raw);
        expect(compiledWhere.params).toContain(parsed.tsquery);

        const orderExprs = toolOrder(filters.sort, parsed);
        expect(orderExprs).toHaveLength(4);
        const firstOrder = dialect.sqlToQuery(orderExprs[0]!);
        expect(firstOrder.sql.toLowerCase()).toContain("desc");
        expect(firstOrder.params).toContain(parsed.raw);
      }),
    );
  });
});

describe("WEB-54-03: merge_search_fields_unique_complete_and_idempotent", () => {
  it("merges arbitrary search fields uniquely in first-seen order and is idempotent", () => {
    const arbNullableField = fc.option(
      fc.oneof(
        fc.string({ maxLength: 40 }),
        fc.array(fc.constantFrom(...VOCAB, "", "  ", "\t"), { maxLength: 8 }).map((xs) => xs.join(" ")),
      ),
      { nil: undefined },
    );

    fc.assert(
      fc.property(fc.array(arbNullableField, { maxLength: 8 }), (fields) => {
        const merged = mergeSearchFields(...fields);
        const tokens = merged ? merged.split(" ") : [];
        expect(new Set(tokens).size).toBe(tokens.length);

        const expected: string[] = [];
        const seen = new Set<string>();
        for (const field of fields) {
          if (!field) continue;
          for (const tok of field.split(/\s+/).filter(Boolean)) {
            if (!seen.has(tok)) {
              seen.add(tok);
              expected.push(tok);
            }
          }
        }
        expect(tokens).toEqual(expected);
      }),
    );

    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }), (a, b) => {
        expect(mergeSearchFields(a, a)).toBe(mergeSearchFields(a));
        expect(mergeSearchFields(mergeSearchFields(a, b), b)).toBe(mergeSearchFields(a, b));
        expect(mergeSearchFields(mergeSearchFields(a, b))).toBe(mergeSearchFields(a, b));
        expect(mergeSearchFields(toSearchField(a), toSearchField(b))).toBe(toSearchField(a, b));
      }),
    );
  });

  it("includes highlights, hardwareNote, and English overlays in toolContentValues searchBody", () => {
    const overlaySlugs = listToolEnOverlaySlugs();
    const arbSlug = fc.oneof(
      fc.stringMatching(/^[a-z0-9]{2,8}(?:-[a-z0-9]{2,6}){0,2}$/),
      ...(overlaySlugs.length > 0 ? [fc.constantFrom(...overlaySlugs)] : []),
    );
    const arbPhrase = fc
      .array(fc.constantFrom(...VOCAB, "cuda", "metal", "ggml", "vulkan", "apple"), { minLength: 2, maxLength: 4 })
      .map((parts) => parts.join(" "));

    const arbToolInput = fc
      .record({
        slug: arbSlug,
        name: arbPhrase,
        tagline: arbPhrase,
        bestFor: arbPhrase,
        highlights: fc.tuple(arbPhrase, arbPhrase, arbPhrase).map(([h1, h2, h3]) => [h1, h2, h3]),
        category: fc.constantFrom<ToolCategoryId>(...TOOL_CATEGORY_IDS),
        platforms: fc.subarray([...PLATFORMS], { minLength: 1 }),
        hardwareNote: fc.option(arbPhrase, { nil: undefined }),
      })
      .map((r): ToolInput => ({
        ...r,
        summary: "A local AI inference runtime and tooling package built for offline workflows.",
        license: "MIT", isOpenSource: true, pricing: "open", hardware: "gpu",
        websiteUrl: "https://example.test", featured: false, published: true,
      }));

    fc.assert(
      fc.property(arbToolInput, (input) => {
        const values = toolContentValues(input);
        const titleTokens = values.searchTitle ? values.searchTitle.split(" ") : [];
        const bodyTokens = values.searchBody ? values.searchBody.split(" ") : [];
        const titleSet = new Set(titleTokens);
        const bodySet = new Set(bodyTokens);

        expect(titleSet.size).toBe(titleTokens.length);
        expect(bodySet.size).toBe(bodyTokens.length);

        for (const h of input.highlights) for (const tok of tokenize(h)) expect(bodySet.has(tok)).toBe(true);
        if (input.hardwareNote) for (const tok of tokenize(input.hardwareNote)) expect(bodySet.has(tok)).toBe(true);

        const overlay = getToolEnOverlay(input.slug);
        if (overlay) {
          for (const tok of tokenize(overlay.tagline)) expect(titleSet.has(tok)).toBe(true);
          for (const h of overlay.highlights) for (const tok of tokenize(h)) expect(bodySet.has(tok)).toBe(true);
          if (overlay.hardwareNote) for (const tok of tokenize(overlay.hardwareNote)) expect(bodySet.has(tok)).toBe(true);
        }
      }),
    );
  });
});
