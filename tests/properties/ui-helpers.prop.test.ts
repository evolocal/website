import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { shortLicense } from "@/components/site/tool-row";
import {
  computeDropdownMenuMaxHeight,
  findNextDropdownIndex,
  findTypeaheadOptionIndex,
} from "@/components/ui/dropdown-select";
import {
  clamp,
  computeDockTickWidth,
  computeScrollFromThumbPos,
  computeThumbLength,
  computeThumbOffset,
  DOCK_RADIUS,
  easeThumbLength,
  extractMatchSnippet,
  MAX_THUMB_RATIO,
} from "@/components/ui/scroll-area/scrollbar-math";
import {
  createSearchDraftState,
  reconcileSearchDraft,
  recordSearchEmission,
  type SearchDraftState,
} from "@/components/ui/search-form";

describe("WEB-50-02: scrollbar_math_roundtrip_bounds_and_snippet_totality", () => {
  it("enforces thumb length bounds, drag/offset roundtrip inversion, easing monotonicity, and dock symmetry", async () => {
    const fin = (min: number, max: number) =>
      fc.double({ min, max, noNaN: true, noDefaultInfinity: true });

    const dim = (max: number) => fc.oneof(fin(-50, 0), fin(1e-6, max));
    await fc.assert(
      fc.property(dim(2000), dim(4000), dim(20000), (trackLen, viewLen, contentLen) => {
        const thumb = computeThumbLength(trackLen, viewLen, contentLen);
        if (trackLen <= 0 || viewLen <= 0 || contentLen <= 0) {
          expect(thumb).toBe(0);
        } else {
          expect(thumb).toBeGreaterThan(0);
          expect(thumb).toBeLessThanOrEqual(Math.min(trackLen, trackLen * MAX_THUMB_RATIO) + 1e-12);
        }
      }),
      { numRuns: 200 },
    );

    await fc.assert(
      fc.property(
        fin(50, 2000),
        fin(1, 20),
        fin(10, 500),
        fin(-100, 25000),
        fin(1, 20000),
        (trackLen, endInset, rawThumb, scrollOffset, maxScroll) => {
          const maxThumb = trackLen - 2 * endInset - 1;
          if (maxThumb <= 1) return;
          const thumbLen = Math.min(rawThumb, maxThumb);
          const offset = computeThumbOffset(trackLen, thumbLen, scrollOffset, maxScroll, endInset);
          const recovered = computeScrollFromThumbPos(offset, trackLen, thumbLen, maxScroll, endInset);
          const expected = clamp(scrollOffset, 0, maxScroll);
          expect(Math.abs(recovered - expected)).toBeLessThanOrEqual(1e-9);
        },
      ),
      { numRuns: 200 },
    );

    await fc.assert(
      fc.property(fin(0, 1000), fin(0, 1000), fin(-1, 2), fin(0.001, 2), (cur, target, dt, extraDt) => {
        const out = easeThumbLength(cur, target, dt);
        if (dt <= 0) {
          expect(out).toBe(cur);
        } else {
          const lo = Math.min(cur, target);
          const hi = Math.max(cur, target);
          expect(out).toBeGreaterThanOrEqual(lo - 1e-9);
          expect(out).toBeLessThanOrEqual(hi + 1e-9);
          const later = easeThumbLength(cur, target, dt + extraDt);
          expect(Math.abs(later - target)).toBeLessThanOrEqual(Math.abs(out - target) + 1e-9);
        }
      }),
      { numRuns: 200 },
    );

    await fc.assert(
      fc.property(fin(-500, 2000), fin(-500, 2000), (pointerY, tickY) => {
        const w1 = computeDockTickWidth(pointerY, tickY);
        const w2 = computeDockTickWidth(tickY, pointerY);
        expect(w1).toBe(w2);
        expect(w1).toBeGreaterThanOrEqual(6);
        expect(w1).toBeLessThanOrEqual(26);
        if (Math.abs(pointerY - tickY) >= DOCK_RADIUS) expect(w1).toBe(6);
      }),
      { numRuns: 150 },
    );
  });

  it("extracts match snippets totally without throwing across arbitrary Unicode text and out-of-bounds indices", async () => {
    const arbText = fc
      .array(
        fc.constantFrom("hello", "world", " ", "\n", "\t", "本地模型推理", "superlongunbrokentoken1234567890abcdef", "🚀"),
        { maxLength: 40 },
      )
      .map((a) => a.join(""));

    await fc.assert(
      fc.property(
        fc.oneof(arbText, fc.string({ maxLength: 200 })),
        fc.integer({ min: -50, max: 300 }),
        fc.integer({ min: -50, max: 300 }),
        (text, matchStart, matchLen) => {
          const snippet = extractMatchSnippet(text, matchStart, matchLen);
          const start = clamp(Math.floor(matchStart), 0, text.length);
          const end = clamp(start + Math.max(0, Math.floor(matchLen)), start, text.length);
          expect(snippet.match).toBe(text.slice(start, end).replace(/\s+/g, " "));
          expect(typeof snippet.prefix).toBe("string");
          expect(typeof snippet.suffix).toBe("string");
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("WEB-56-02: search_form_draft_echo_reconciliation_state_machine", () => {
  it("preserves user typing on delayed URL echoes and syncs on external navigation across arbitrary command sequences", async () => {
    const arbQuery = fc.oneof(
      fc.constantFrom("", "qwen", "llama", "ollama", "vllm", "mlx", "中文"),
      fc.string({ maxLength: 20 }),
    );
    const arbCmd = fc.oneof(
      arbQuery.map((value) => ({ type: "input" as const, value })),
      arbQuery.map((query) => ({ type: "emit" as const, query })),
      arbQuery.map((nextDefault) => ({ type: "reconcile" as const, nextDefault })),
    );

    await fc.assert(
      fc.property(arbQuery, fc.array(arbCmd, { minLength: 1, maxLength: 40 }), (initial, cmds) => {
        let state: SearchDraftState = createSearchDraftState(initial);
        expect(state).toEqual({
          syncedDefault: initial,
          value: initial,
          pendingEchoes: [],
          externalSyncCount: 0,
        });

        for (const cmd of cmds) {
          expect(reconcileSearchDraft(state, state.syncedDefault)).toBe(state);
          expect(state.pendingEchoes.length).toBeLessThanOrEqual(10);

          if (cmd.type === "input") {
            state = { ...state, value: cmd.value };
          } else if (cmd.type === "emit") {
            const next = recordSearchEmission(state, cmd.query);
            expect(next.pendingEchoes.length).toBeLessThanOrEqual(10);
            expect(next.value).toBe(state.value);
            state = next;
          } else {
            const prev = state;
            const next = reconcileSearchDraft(prev, cmd.nextDefault);
            if (cmd.nextDefault === prev.syncedDefault) {
              expect(next).toBe(prev);
            } else {
              const echoIdx = prev.pendingEchoes.indexOf(cmd.nextDefault);
              if (echoIdx !== -1) {
                expect(next.syncedDefault).toBe(cmd.nextDefault);
                expect(next.pendingEchoes).toEqual(prev.pendingEchoes.slice(echoIdx + 1));
                expect(next.value).toBe(prev.value);
                expect(next.externalSyncCount).toBe(prev.externalSyncCount);
              } else {
                expect(next).toEqual({
                  syncedDefault: cmd.nextDefault,
                  value: cmd.nextDefault,
                  pendingEchoes: [],
                  externalSyncCount: prev.externalSyncCount + 1,
                });
              }
            }
            state = next;
          }
          expect(state.pendingEchoes.length).toBeLessThanOrEqual(10);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("WEB-57-01: short_license_delimiter_truncation_and_idempotence", () => {
  it("truncates on ASCII and fullwidth parentheses/semicolons idempotently with non-empty fallback", async () => {
    const arbDelim = fc.constantFrom("(", "（", ";", "；");
    const arbLicense = fc.oneof(
      fc.string({ maxLength: 60 }),
      fc
        .tuple(
          fc.constantFrom("", "  ", "Apache 2.0", "MIT", "  GPL-3.0  ", "Llama 3.3"),
          arbDelim,
          fc.string({ maxLength: 40 }),
        )
        .map(([head, d, tail]) => `${head}${d}${tail}`),
    );

    await fc.assert(
      fc.property(arbLicense, (raw) => {
        const shortened = shortLicense(raw);
        expect(shortLicense(shortened)).toBe(shortened);

        const firstSegment = raw.split(/[（(;；]/)[0]?.trim() ?? "";
        if (firstSegment.length > 0) {
          expect(shortened).toBe(firstSegment);
          expect(shortened).not.toMatch(/[（(;；]/);
        } else {
          expect(shortened).toBe(raw);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("WEB-59-01: dropdown_select_height_clamping_navigation_and_typeahead", () => {
  it("clamps menu max height monotonically to [72, 272] integers", async () => {
    const fin = fc.double({ min: -500, max: 2000, noNaN: true, noDefaultInfinity: true });

    await fc.assert(
      fc.property(fin, fin, (x, y) => {
        const a = Math.min(x, y);
        const b = Math.max(x, y);
        const ha = computeDropdownMenuMaxHeight(a);
        const hb = computeDropdownMenuMaxHeight(b);

        expect(Number.isInteger(ha)).toBe(true);
        expect(Number.isInteger(hb)).toBe(true);
        expect(ha).toBeGreaterThanOrEqual(72);
        expect(ha).toBeLessThanOrEqual(272);
        expect(ha).toBeLessThanOrEqual(hb);
        if (a <= 78) expect(ha).toBe(72);
        if (b >= 278) expect(hb).toBe(272);
      }),
      { numRuns: 200 },
    );
  });

  it("wraps keyboard indices cleanly and prioritizes prefix matches in typeahead", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -5, max: 50 }),
        fc.integer({ min: -5, max: 55 }),
        fc.constantFrom("ArrowDown" as const, "ArrowUp" as const, "Home" as const, "End" as const),
        (count, currentIndex, key) => {
          const next = findNextDropdownIndex(currentIndex, key, count);
          if (count <= 0) {
            expect(next).toBe(-1);
          } else {
            expect(next).toBeGreaterThanOrEqual(0);
            expect(next).toBeLessThan(count);
            if (key === "Home") expect(next).toBe(0);
            if (key === "End") expect(next).toBe(count - 1);
            if (currentIndex >= 0 && currentIndex < count) {
              const downThenUp = findNextDropdownIndex(
                findNextDropdownIndex(currentIndex, "ArrowDown", count),
                "ArrowUp",
                count,
              );
              expect(downThenUp).toBe(currentIndex);
            }
          }
        },
      ),
      { numRuns: 200 },
    );

    const arbOptionLabel = fc.oneof(
      fc.constantFrom("Apple M4 Max", "NVIDIA RTX 4090", "AMD RX 7900", "Max Speed", "rtx-5090", "CUDA + CPU"),
      fc.stringMatching(/^[A-Za-z0-9 -]{1,20}$/),
    );
    await fc.assert(
      fc.property(
        fc.array(arbOptionLabel.map((label) => ({ label })), { minLength: 0, maxLength: 15 }),
        fc.oneof(fc.constantFrom("", "   ", "a", "m4", "max", "rtx", "90", "zzz"), fc.string({ maxLength: 8 })),
        fc.integer({ min: -3, max: 20 }),
        (options, query, startIndex) => {
          const idx = findTypeaheadOptionIndex(options, query, startIndex);
          const norm = query.trim().toLowerCase();
          const hasPrefix = norm.length > 0 && options.some((o) => o.label.toLowerCase().startsWith(norm));
          const hasSubstr = norm.length > 0 && options.some((o) => o.label.toLowerCase().includes(norm));

          if (!norm || !hasSubstr) {
            expect(idx).toBe(-1);
          } else {
            expect(idx).toBeGreaterThanOrEqual(0);
            expect(idx).toBeLessThan(options.length);
            const matchedLabel = options[idx]!.label.toLowerCase();
            if (hasPrefix) {
              expect(matchedLabel.startsWith(norm)).toBe(true);
            } else {
              expect(matchedLabel.includes(norm)).toBe(true);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
