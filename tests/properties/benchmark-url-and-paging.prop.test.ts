import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { BenchmarkTab } from "@/modules/community/benchmark-rows";
import { parseHashTab } from "@/modules/community/benchmark-url-state";
import {
  CATEGORY_SCORE_KEY_RE,
  MAX_CATEGORY_SCORES,
  MAX_CATEGORY_TOTAL,
  normalizeCategoryScoresDisplay,
  parseCategoryScores,
  parseMedianCategoryPassRates,
  type CategoryScoresDisplayMap,
  type CategoryScoresRecord,
} from "@/modules/community/os-ops";
import { fetchAllPages } from "@/modules/community/paged-fetch";

const TABS: readonly BenchmarkTab[] = ["official", "aggregates", "submissions"];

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

describe("WEB-52-01: category_scores_normalization", () => {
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

describe("WEB-63-05: benchmark_url_tab_hash_parsing", () => {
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

  const arbNonTabHash = fc.constantFrom("", "#guide", "#faq", "#notes", "#benchmarks-header", "#section-1");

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
});
