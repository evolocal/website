import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  AGENT_INTERACTION_SUITE,
  AGENT_SORT_KEYS,
  isAgentSortKey,
} from "@/modules/community/agent-interaction";
import type { GroupBy } from "@/modules/community/benchmark-dimensions";
import type {
  BenchmarkTab,
  PlatformFilter,
  ReasoningFilter,
  SortDir,
  SortKey,
  TuningFilter,
} from "@/modules/community/benchmark-rows";
import {
  DEFAULT_VIEW_STATE,
  applyViewStatePatch,
  buildViewStateUrl,
  parseHashTab,
  parseViewState,
  resolveSerializedHash,
  serializeViewState,
  type BenchmarkViewState,
} from "@/modules/community/benchmark-url-state";
import { mergeGalleryPage, type GalleryState } from "@/modules/community/gallery-paging";
import {
  CATEGORY_SCORE_KEY_RE,
  MAX_CATEGORY_SCORES,
  MAX_CATEGORY_TOTAL,
  OS_OPS_KEYS,
  OS_OPS_SUITE,
  isOsOpsSortKey,
  normalizeCategoryScoresDisplay,
  parseCategoryScores,
  parseMedianCategoryPassRates,
  type CategoryScoresDisplayMap,
  type CategoryScoresRecord,
} from "@/modules/community/os-ops";
import { fetchAllPages } from "@/modules/community/paged-fetch";

const TABS: readonly BenchmarkTab[] = ["official", "aggregates", "submissions"];
const PLATFORMS: readonly PlatformFilter[] = ["all", "huggingface", "modelscope"];
const REASONINGS: readonly ReasoningFilter[] = ["all", "off", "on"];
const TUNINGS: readonly TuningFilter[] = ["all", "tuned", "exact"];
const GROUPS: readonly GroupBy[] = ["auto", "model", "hardware", "engine", "quant", "none"];
const NON_OS_SORTS: readonly SortKey[] = [
  "pass_rate",
  "speed",
  "tuning_gain",
  "memory",
  "latency",
  "date",
];
const ALL_SORTS: readonly SortKey[] = [...NON_OS_SORTS, ...OS_OPS_KEYS, ...AGENT_SORT_KEYS];
const DIRS: readonly SortDir[] = ["desc", "asc"];

const arbTrimmedToken = fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,14}$/);

const arbNormalizedViewState: fc.Arbitrary<BenchmarkViewState> = fc
  .record({
    tab: fc.constantFrom<BenchmarkTab>(...TABS),
    query: fc.oneof(fc.constant(""), fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,14}$/)),
    hardware: fc.oneof(fc.constant("all"), arbTrimmedToken),
    platform: fc.constantFrom<PlatformFilter>(...PLATFORMS),
    reasoning: fc.constantFrom<ReasoningFilter>(...REASONINGS),
    tuning: fc.constantFrom<TuningFilter>(...TUNINGS),
    engine: fc.oneof(fc.constant("all"), arbTrimmedToken),
    quant: fc.oneof(fc.constant("all"), arbTrimmedToken),
    suite: fc.oneof(
      fc.constant("all"),
      fc.constant(OS_OPS_SUITE),
      fc.constant(AGENT_INTERACTION_SUITE),
      fc.constantFrom("zh-core", "zh-smoke"),
      arbTrimmedToken,
    ),
    agent: fc.oneof(fc.constant("all"), fc.constantFrom("dima", "codex"), arbTrimmedToken),
    contextTier: fc.constantFrom("all", "131072", "204800", "262144"),
    group: fc.constantFrom<GroupBy>(...GROUPS),
    sort: fc.constantFrom<SortKey>(...ALL_SORTS),
    dir: fc.constantFrom<SortDir>(...DIRS),
  })
  .map((state) => ({
    ...state,
    sort:
      (state.suite !== OS_OPS_SUITE && isOsOpsSortKey(state.sort)) ||
      (state.suite !== AGENT_INTERACTION_SUITE && isAgentSortKey(state.sort))
        ? DEFAULT_VIEW_STATE.sort
        : state.sort,
  }));

describe("WEB-22-01: fetch_all_pages_complete_and_truthful_total", () => {
  it("requests contiguous non-overlapping ranges within pageSize/cap, returns exact slice and truthful total, and stops early", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer(), { maxLength: 160 }),
        fc.integer({ min: 1, max: 40 }),
        fc.integer({ min: 1, max: 100 }),
        fc.boolean(),
        async (dataset, pageSize, cap, reportExactCount) => {
          const calls: Array<{ from: number; to: number; withCount: boolean; returned: number }> = [];

          const result = await fetchAllPages<number>(
            async (from, to, withCount) => {
              const slice = dataset.slice(from, to + 1);
              calls.push({ from, to, withCount, returned: slice.length });
              return {
                data: slice,
                error: null,
                count: withCount && reportExactCount ? dataset.length : null,
              };
            },
            { pageSize, cap },
          );

          expect(calls.length).toBeGreaterThanOrEqual(1);
          expect(calls[0]!.from).toBe(0);

          for (let i = 0; i < calls.length; i++) {
            const call = calls[i]!;
            const requested = call.to - call.from + 1;
            expect(call.to).toBeGreaterThanOrEqual(call.from);
            expect(requested).toBeLessThanOrEqual(pageSize);
            expect(call.to).toBeLessThan(cap);
            expect(call.withCount).toBe(call.from === 0);
            if (i > 0) {
              expect(call.from).toBe(calls[i - 1]!.from + calls[i - 1]!.returned);
            }
            if (i < calls.length - 1) {
              expect(call.returned).toBeGreaterThan(0);
              expect(call.returned).toBeLessThanOrEqual(requested);
            }
          }

          const expectedRows = dataset.slice(0, cap);
          const expectedTotal = reportExactCount
            ? Math.max(dataset.length, expectedRows.length)
            : expectedRows.length;

          expect(result.rows).toEqual(expectedRows);
          expect(result.total).toBe(expectedTotal);

          const expectedCalls =
            dataset.length === 0
              ? 1
              : reportExactCount
                ? Math.ceil(expectedRows.length / pageSize)
                : dataset.length >= cap
                  ? Math.ceil(cap / pageSize)
                  : Math.ceil(dataset.length / pageSize) + 1;
          expect(calls).toHaveLength(expectedCalls);
        },
      ),
    );
  });

  it("propagates page fetch errors immediately without issuing extra requests", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 0, max: 3 }),
        fc.stringMatching(/^[a-z0-9_-]{3,20}$/),
        async (pageSize, failAtPage, errMsg) => {
          let calls = 0;
          await expect(
            fetchAllPages<number>(
              async (from, to) => {
                const idx = calls++;
                if (idx === failAtPage) {
                  return { data: null, error: { message: errMsg }, count: null };
                }
                const len = to - from + 1;
                return {
                  data: Array.from({ length: len }, (_, k) => from + k),
                  error: null,
                  count: null,
                };
              },
              { pageSize, cap: pageSize * (failAtPage + 2) },
            ),
          ).rejects.toThrow(errMsg);
          expect(calls).toBe(failAtPage + 1);
        },
      ),
    );
  });
});

describe("WEB-26-01: gallery_paging_dedup_and_short_page_termination", () => {
  interface GalleryItem {
    id: number;
    tag: string;
  }

  it("maintains unique keys in first-seen order, accurate done/total termination, and idempotence on re-merged keys", () => {
    const arbPage = fc.record({
      rows: fc.uniqueArray(
        fc.record<GalleryItem>({
          id: fc.integer({ min: 1, max: 40 }),
          tag: fc.stringMatching(/^[a-z]{1,4}$/),
        }),
        { selector: (r) => r.id, maxLength: 35 },
      ),
      total: fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }),
    });

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.array(arbPage, { minLength: 1, maxLength: 8 }),
        (pageSize, pages) => {
          const keyOf = (row: GalleryItem) => String(row.id);
          let state: GalleryState<GalleryItem> = { rows: [], total: null, done: false };
          const expectedIds: number[] = [];
          const seenIds = new Set<number>();

          for (const page of pages) {
            const prev = state;
            state = mergeGalleryPage(prev, page, pageSize, keyOf);

            for (const item of page.rows) {
              if (!seenIds.has(item.id)) {
                seenIds.add(item.id);
                expectedIds.push(item.id);
              }
            }

            const actualIds = state.rows.map((r) => r.id);
            expect(new Set(actualIds).size).toBe(actualIds.length);
            expect(actualIds).toEqual(expectedIds);

            const prevRawOffset = prev.rawOffset ?? prev.rows.length;
            const nextRawOffset = prevRawOffset + page.rows.length;
            const addedCount = expectedIds.length - prev.rows.length;
            const reportedTotal = page.total ?? prev.total;
            const expectedDone =
              page.rows.length === 0 ||
              page.rows.length < pageSize ||
              addedCount === 0 ||
              (reportedTotal !== null && (reportedTotal <= state.rows.length || nextRawOffset >= reportedTotal));
            expect(state.done).toBe(expectedDone);
            if (state.done) {
              expect(state.total).toBe(state.rows.length);
            } else {
              expect(state.total).toBe(reportedTotal);
            }

            const duplicateReplay = mergeGalleryPage(
              state,
              { rows: [...state.rows].reverse(), total: page.total },
              pageSize,
              keyOf,
            );
            expect(duplicateReplay.rows).toEqual(state.rows);
          }
        },
      ),
    );
  });
});

describe("WEB-52-01: url_sort_sanitization_roundtrip_and_category_scores_normalization", () => {
  it("sanitizes OS-ops sort keys whenever suite !== zh-os-ops on parse and suite-change patches, and roundtrips normalized states", () => {
    const arbQueryString = fc
      .record({
        tab: fc.option(fc.constantFrom(...TABS, "invalid", ""), { nil: undefined }),
        q: fc.option(fc.constantFrom("", "qwen", "llama 8b", "模型"), { nil: undefined }),
        hw: fc.option(fc.constantFrom("all", "apple-m4-max-64gb", "Apple-M4-Max-64GB", "  "), { nil: undefined }),
        platform: fc.option(fc.constantFrom(...PLATFORMS, "github"), { nil: undefined }),
        reasoning: fc.option(fc.constantFrom(...REASONINGS, "maybe"), { nil: undefined }),
        tuning: fc.option(fc.constantFrom(...TUNINGS, "bogus"), { nil: undefined }),
        engine: fc.option(fc.constantFrom("all", "vllm", "llama-cpp", "Llama-Cpp"), { nil: undefined }),
        quant: fc.option(fc.constantFrom("all", "q4_k_m", "Q4_K_M"), { nil: undefined }),
        suite: fc.option(
          fc.oneof(
            fc.constantFrom(
              "all",
              "zh-core",
              "ZH-CORE",
              OS_OPS_SUITE,
              AGENT_INTERACTION_SUITE,
              "AGENT-INTERACTION",
              "zh-smoke",
              "  ",
            ),
            arbTrimmedToken,
          ),
          { nil: undefined },
        ),
        agent: fc.option(fc.constantFrom("all", "dima", "codex", "  "), { nil: undefined }),
        ctx: fc.option(fc.constantFrom("all", "131072", "204800", "bad", "0", "-1"), { nil: undefined }),
        group: fc.option(fc.constantFrom(...GROUPS, "chip"), { nil: undefined }),
        sort: fc.option(fc.constantFrom(...ALL_SORTS, "bogus", ""), { nil: undefined }),
        dir: fc.option(fc.constantFrom(...DIRS, "up"), { nil: undefined }),
      })
      .map((entries) => {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(entries)) {
          if (v !== undefined) params.set(k, v);
        }
        return params.toString();
      });

    fc.assert(
      fc.property(arbQueryString, (qs) => {
        const parsed = parseViewState(qs);
        if (parsed.suite !== OS_OPS_SUITE) {
          expect(isOsOpsSortKey(parsed.sort)).toBe(false);
        }
        if (parsed.suite !== AGENT_INTERACTION_SUITE) {
          expect(isAgentSortKey(parsed.sort)).toBe(false);
        }
        expect(parseViewState(serializeViewState(parsed))).toEqual(parsed);
      }),
    );

    expect(
      parseViewState("engine=Llama-Cpp&quant=Q4_K_M&suite=ZH-CORE&hw=Apple-M4-Max&agent=DIMA"),
    ).toMatchObject({
      engine: "llama-cpp",
      quant: "q4_k_m",
      suite: "zh-core",
      hardware: "apple-m4-max",
      agent: "dima",
    });

    const resetFromAgentSort = parseViewState("suite=zh-core&sort=warm_ttft&dir=asc");
    expect(resetFromAgentSort.sort).toBe(DEFAULT_VIEW_STATE.sort);
    expect(resetFromAgentSort.dir).toBe(DEFAULT_VIEW_STATE.dir);

    const resetFromOsSort = parseViewState("suite=zh-core&sort=os_linux&dir=asc");
    expect(resetFromOsSort.sort).toBe(DEFAULT_VIEW_STATE.sort);
    expect(resetFromOsSort.dir).toBe(DEFAULT_VIEW_STATE.dir);

    const keptAgentSort = parseViewState("suite=AGENT-INTERACTION&sort=warm_ttft&dir=asc");
    expect(keptAgentSort.suite).toBe(AGENT_INTERACTION_SUITE);
    expect(keptAgentSort.sort).toBe("warm_ttft");
    expect(keptAgentSort.dir).toBe("asc");

    fc.assert(
      fc.property(
        arbNormalizedViewState,
        fc.constantFrom(...OS_OPS_KEYS),
        fc.constantFrom<SortDir>(...DIRS),
        fc.oneof(fc.constantFrom("all", "zh-core", AGENT_INTERACTION_SUITE, "zh-smoke"), arbTrimmedToken).filter(
          (s) => s !== OS_OPS_SUITE,
        ),
        (state, osSort, dir, nonOsSuite) => {
          expect(parseViewState(serializeViewState(state))).toEqual(state);

          const osState: BenchmarkViewState = { ...state, suite: OS_OPS_SUITE, sort: osSort, dir };
          expect(parseViewState(serializeViewState(osState))).toEqual(osState);

          const patched = applyViewStatePatch(osState, { suite: nonOsSuite });
          expect(patched.suite).toBe(nonOsSuite);
          expect(patched.sort).toBe(DEFAULT_VIEW_STATE.sort);
          expect(patched.dir).toBe(DEFAULT_VIEW_STATE.dir);
          expect(isOsOpsSortKey(patched.sort)).toBe(false);
        },
      ),
    );

    fc.assert(
      fc.property(
        arbNormalizedViewState,
        fc.constantFrom(...AGENT_SORT_KEYS),
        fc.constantFrom<SortDir>(...DIRS),
        fc.oneof(fc.constantFrom("all", "zh-core", OS_OPS_SUITE, "zh-smoke"), arbTrimmedToken).filter(
          (s) => s !== AGENT_INTERACTION_SUITE,
        ),
        (state, agentSort, dir, nonAgentSuite) => {
          const agentState: BenchmarkViewState = {
            ...state,
            suite: AGENT_INTERACTION_SUITE,
            sort: agentSort,
            dir,
          };
          expect(parseViewState(serializeViewState(agentState))).toEqual(agentState);

          const patched = applyViewStatePatch(agentState, { suite: nonAgentSuite });
          expect(patched.suite).toBe(nonAgentSuite);
          expect(patched.sort).toBe(DEFAULT_VIEW_STATE.sort);
          expect(patched.dir).toBe(DEFAULT_VIEW_STATE.dir);
          expect(isAgentSortKey(patched.sort)).toBe(false);
        },
      ),
    );
  });

  it("enforces strict bounds in parseCategoryScores/parseMedianCategoryPassRates and idempotence in normalizeCategoryScoresDisplay", () => {
    const arbValidKey = fc.stringMatching(/^[a-z][a-z0-9_]{0,12}$/);
    const arbInvalidKey = fc.constantFrom("BadKey", "os-linux", "123cat", "", "a".repeat(33), "_lead");
    const arbValidScore = fc
      .integer({ min: 1, max: MAX_CATEGORY_TOTAL })
      .chain((total) =>
        fc.integer({ min: 0, max: total }).chain((passed) =>
          fc.record({
            passed: fc.constant(passed),
            total: fc.constant(total),
            pass_rate: fc.oneof(
              fc.constant(passed / total),
              fc.constant(undefined),
              fc.constant(null),
            ),
          }),
        ),
      );
    const arbInvalidScore = fc.oneof(
      fc.constantFrom(null, "bad", 42, []),
      fc.constant({ passed: 11, total: 10, pass_rate: 1 }),
      fc.constant({ passed: -1, total: 10, pass_rate: 0 }),
      fc.constant({ passed: 1, total: 0, pass_rate: 0 }),
      fc.constant({ passed: 1, total: MAX_CATEGORY_TOTAL + 1, pass_rate: 0 }),
      fc.constant({ passed: 1.5, total: 10, pass_rate: 0.15 }),
      fc.constant({ passed: 1, total: 10, pass_rate: 1.1 }),
      fc.constant({ passed: 1, total: 10, pass_rate: -0.1 }),
      fc.constant({ passed: 1, total: 10, pass_rate: Number.NaN }),
    );

    const arbMixedCategoryObj = fc.oneof(
      fc.constantFrom(null, undefined, [], "str", 123),
      fc.dictionary(
        fc.oneof(arbValidKey, arbInvalidKey),
        fc.oneof(arbValidScore, arbInvalidScore),
        { maxKeys: 24 },
      ),
    );

    fc.assert(
      fc.property(arbMixedCategoryObj, (raw) => {
        const parsed = parseCategoryScores(raw);
        if (parsed !== null) {
          const entries = Object.entries(parsed);
          expect(entries.length).toBeGreaterThan(0);
          expect(entries.length).toBeLessThanOrEqual(MAX_CATEGORY_SCORES);
          for (const [key, item] of entries) {
            expect(CATEGORY_SCORE_KEY_RE.test(key)).toBe(true);
            expect(Number.isInteger(item.passed)).toBe(true);
            expect(Number.isInteger(item.total)).toBe(true);
            expect(item.passed).toBeGreaterThanOrEqual(0);
            expect(item.total).toBeGreaterThanOrEqual(1);
            expect(item.total).toBeLessThanOrEqual(MAX_CATEGORY_TOTAL);
            expect(item.passed).toBeLessThanOrEqual(item.total);
            expect(Number.isFinite(item.pass_rate)).toBe(true);
            expect(item.pass_rate).toBeGreaterThanOrEqual(0);
            expect(item.pass_rate).toBeLessThanOrEqual(1);
          }
        }
        const normalized = normalizeCategoryScoresDisplay(parsed);
        expect(normalizeCategoryScoresDisplay(normalized)).toEqual(normalized);
      }),
    );

    const arbMixedMedianObj = fc.oneof(
      fc.constantFrom(null, undefined, [], "str", 42),
      fc.dictionary(
        fc.oneof(arbValidKey, arbInvalidKey),
        fc.oneof(
          fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000),
          fc.constantFrom(-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY, "0.5", null),
        ),
        { maxKeys: 24 },
      ),
    );

    fc.assert(
      fc.property(arbMixedMedianObj, (raw) => {
        const parsed = parseMedianCategoryPassRates(raw);
        if (parsed !== null) {
          const entries = Object.entries(parsed);
          expect(entries.length).toBeGreaterThan(0);
          expect(entries.length).toBeLessThanOrEqual(MAX_CATEGORY_SCORES);
          for (const [key, item] of entries) {
            expect(CATEGORY_SCORE_KEY_RE.test(key)).toBe(true);
            expect(item).toMatchObject({ passed: null, total: null });
            if (!item) continue;
            expect(item.passed).toBeNull();
            expect(item.total).toBeNull();
            expect(Number.isFinite(item.passRate)).toBe(true);
            expect(item.passRate).toBeGreaterThanOrEqual(0);
            expect(item.passRate).toBeLessThanOrEqual(1);
          }
        }
        const once = normalizeCategoryScoresDisplay(
          raw as CategoryScoresDisplayMap | CategoryScoresRecord | null | undefined,
        );
        expect(normalizeCategoryScoresDisplay(once)).toEqual(once);
      }),
    );
  });
});

describe("WEB-63-05: benchmark_url_tab_hash_precedence_and_stale_clearing", () => {
  const arbCaseTransform = fc.constantFrom("lower", "upper", "mixed");
  const applyCase = (s: string, mode: string) =>
    mode === "upper"
      ? s.toUpperCase()
      : mode === "mixed"
        ? s
            .split("")
            .map((ch, idx) => (idx % 2 === 0 ? ch.toUpperCase() : ch.toLowerCase()))
            .join("")
        : s.toLowerCase();

  const arbTabHash = fc
    .tuple(
      fc.constantFrom("", "benchmarks-tab-", "benchmarks-panel-"),
      fc.constantFrom<BenchmarkTab>(...TABS),
      arbCaseTransform,
    )
    .map(([prefix, tab, mode]) => `#${applyCase(`${prefix}${tab}`, mode)}`);

  const arbNonTabHash = fc.constantFrom("", "#guide", "#faq", "#notes", "#benchmarks-header", "#section-1");
  const arbUrlHash = fc.oneof(arbTabHash, arbNonTabHash);

  it("parses tab hashes case-insensitively with whitespace tolerance and returns null for non-tab anchors", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("", "benchmarks-tab-", "benchmarks-panel-"),
        fc.constantFrom<BenchmarkTab>(...TABS),
        arbCaseTransform,
        fc.constantFrom("", " ", "  "),
        fc.constantFrom("", " ", "  "),
        (prefix, tab, mode, lead, trail) => {
          const hash = `#${lead}${applyCase(`${prefix}${tab}`, mode)}${trail}`;
          expect(parseHashTab(hash)).toBe(tab);
        },
      ),
    );

    fc.assert(
      fc.property(arbNonTabHash, (hash) => {
        expect(parseHashTab(hash)).toBeNull();
      }),
    );
  });

  it("gives ?tab= precedence over hash, clears stale tab hashes while preserving anchors, and recovers tab on reparse", () => {
    const arbQueryTab = fc.oneof(
      fc.constantFrom<BenchmarkTab>(...TABS),
      fc.constant(undefined),
      fc.constantFrom("invalid", "", "Official", "community"),
    );

    fc.assert(
      fc.property(arbQueryTab, arbUrlHash, (queryTab, hash) => {
        const qs = queryTab === undefined ? "" : new URLSearchParams({ tab: queryTab }).toString();
        const parsed = parseViewState(qs, hash);
        const isValidQueryTab =
          queryTab !== undefined && (TABS as readonly string[]).includes(queryTab);
        const expectedTab = isValidQueryTab
          ? (queryTab as BenchmarkTab)
          : (parseHashTab(hash) ?? DEFAULT_VIEW_STATE.tab);

        expect(parsed.tab).toBe(expectedTab);
      }),
    );

    fc.assert(
      fc.property(arbNormalizedViewState, arbUrlHash, (state, hash) => {
        const resolvedHash = resolveSerializedHash(state, hash);
        const hashTab = parseHashTab(hash);
        const shouldClear = !hash || (hashTab !== null && hashTab !== state.tab);

        if (shouldClear) {
          expect(resolvedHash).toBe("");
        } else {
          expect(resolvedHash).toBe(hash);
        }

        const builtUrl = buildViewStateUrl("/benchmarks", state, hash);
        const parsedUrl = new URL(builtUrl, "https://evolocal.dev");
        const reparsed = parseViewState(parsedUrl.search, parsedUrl.hash);
        expect(reparsed.tab).toBe(state.tab);
        expect(reparsed).toEqual(state);
      }),
    );
  });
});
