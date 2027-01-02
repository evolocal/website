import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { shortLicense } from "@/components/site/tool-row";
import {
  createSearchDraftState,
  reconcileSearchDraft,
  recordSearchEmission,
  type SearchDraftState,
} from "@/components/ui/search-form";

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
