import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AGENT_SORT_KEYS,
  agentSortMetricValue,
  isAgentSortKey,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import {
  aggregateToRow, buildHardwareIndex, compareRows, filterAggregateRows, hardwareOptions,
  isUnknownHardware, memoryFootprint, normalizeHardwareKey, officialToRow, resolveSubmissionMeta,
  sortRows, submissionToRow, summarize, type BenchmarkRow, type BenchmarkSort, type SortDir,
  type SortKey, type SubmittedModelIdentity,
} from "@/modules/community/benchmark-rows";
import { fetchPublicBenchmarkSvgsCursor } from "@/modules/community/client-paging-api";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";
import { OS_OPS_KEYS, isOsOpsSortKey, osOpsPassRate, type CategoryScoresDisplayMap } from "@/modules/community/os-ops";

import { aggregate, official, submission } from "../benchmark-test-fixtures";

const KNOWN_HW_PROFILES = [
  { hwClass: "apple-m4-max-64g", hwLabel: "Apple M4 Max 64GB" },
  { hwClass: "apple-m5-pro-64g", hwLabel: "Apple M5 Pro 64GB" },
  { hwClass: "nvidia-rtx-4090-24g", hwLabel: "NVIDIA RTX 4090 24GB" },
  { hwClass: "nvidia-rtx-5090-32g", hwLabel: "NVIDIA RTX 5090 32GB" },
  { hwClass: "amd-rx-7900-xtx", hwLabel: "AMD RX 7900 XTX 24GB" },
  { hwClass: "intel-arc-b580", hwLabel: "Intel Arc B580 12GB" },
] as const;

const SORT_KEYS: readonly SortKey[] = [
  "pass_rate",
  "speed",
  "tuning_gain",
  "memory",
  "latency",
  "date",
  ...OS_OPS_KEYS,
  ...AGENT_SORT_KEYS,
];
const EMPTY_HW = buildHardwareIndex([], [], []);

const arbRate = fc.integer({ min: 0, max: 1000 }).map((n) => n / 1000);
const arbSpeed = fc.integer({ min: 1, max: 50_000 }).map((n) => n / 100);
const arbLatency = fc.integer({ min: 0, max: 100_000 }).map((n) => n / 10);
const arbBytes = fc.integer({ min: 0, max: 64_000_000_000 });
const arbIsoDate = fc
  .integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2026, 11, 31) })
  .map((ms) => new Date(ms).toISOString());

const arbCategoryScoresDisplay: fc.Arbitrary<CategoryScoresDisplayMap | null> = fc.option(
  fc
    .record({
      os_windows: fc.option(arbRate, { nil: undefined }),
      os_linux: fc.option(arbRate, { nil: undefined }),
      os_macos: fc.option(arbRate, { nil: undefined }),
    })
    .map((raw) => {
      const out: CategoryScoresDisplayMap = {};
      for (const k of OS_OPS_KEYS) {
        if (raw[k] !== undefined) out[k] = { passed: null, total: null, passRate: raw[k]! };
      }
      return Object.keys(out).length > 0 ? out : null;
    }),
  { nil: null },
);

function arbBenchmarkRow(key: string, sampleCountArb: fc.Arbitrary<number | null>): fc.Arbitrary<BenchmarkRow> {
  return fc
    .record({
      artifactId: fc.constantFrom("model-a", "model-b", "model-c", "model-d"),
      profile: fc.constantFrom(...KNOWN_HW_PROFILES),
      engine: fc.constantFrom("llama-cpp", "mlx-lm", "vllm", "splash"),
      quant: fc.constantFrom("", "Q4_K_M", "Q8_0"),
      passRate: fc.option(arbRate, { nil: null }),
      speed: fc.option(arbSpeed, { nil: null }),
      peakMemBytes: fc.option(arbBytes, { nil: null }),
      peakGpuMemBytes: fc.option(arbBytes, { nil: null }),
      latencyP50Ms: fc.option(arbLatency, { nil: null }),
      date: fc.oneof(fc.constant(""), arbIsoDate),
      categoryScores: arbCategoryScoresDisplay,
      agentMetrics: fc.option(
        fc.record({
          cold_prefill_tps: fc.option(arbSpeed, { nil: null }),
          warm_ttft_p50_ms: fc.option(arbLatency, { nil: null }),
          cache_hit_rate: fc.option(arbRate, { nil: null }),
          valid_tool_call_rate: fc.option(arbRate, { nil: null }),
        }).map((m): AgentMetricsRecord => ({
          agent_id: "dima",
          agent_version: "0.4.1",
          protocol_mode: "native_chat",
          scenario_id: "repo-fix-128k",
          context_tier: 131072,
          actual_context_min_tokens: 98304,
          actual_context_median_tokens: 131072,
          actual_context_max_tokens: 163840,
          sweet_spot_reached: true,
          cold_prefill_tps: m.cold_prefill_tps,
          cold_ttft_s: null,
          prefill_source: "engine",
          warm_ttft_p50_ms: m.warm_ttft_p50_ms,
          warm_ttft_p95_ms: m.warm_ttft_p50_ms,
          incremental_prefill_tps: null,
          cache_hit_rate: m.cache_hit_rate,
          agent_prefix_stability: null,
          decode_tps_median: null,
          decode_curve: [],
          primary_turns: 4,
          total_tool_calls: 6,
          valid_tool_call_rate: m.valid_tool_call_rate,
          protocol_errors: 0,
          compaction_count: 0,
          completion_status: "completed",
          wall_time_s: null,
          model_time_s: null,
          agent_overhead_s: null,
        })),
        { nil: null },
      ),
      sampleCount: sampleCountArb,
      tuning: fc.option(
        fc.record({
          source: fc.constantFrom("strata_auto" as const, "llama_cpp_auto" as const),
          answer_class: fc.option(
            fc.constantFrom("exact" as const, "placement" as const, "quality" as const),
            { nil: undefined },
          ),
          gain_pct: fc.option(fc.integer({ min: -200, max: 1000 }).map((n) => n / 10), { nil: undefined }),
        }),
        { nil: null },
      ),
    })
    .map((r): BenchmarkRow => ({
      ...officialToRow(
        official({
          id: key, artifact_id: r.artifactId, quantization: r.quant, hardware_label: r.profile.hwLabel,
          engine: r.engine, pass_rate: r.passRate, speed_tps: r.speed, peak_mem_bytes: r.peakMemBytes,
          peak_gpu_mem_bytes: r.peakGpuMemBytes, latency_p50_ms: r.latencyP50Ms, measured_at: r.date,
        }),
        EMPTY_HW,
      ),
      key,
      meta: r.quant
        ? { title: `Title ${r.artifactId}`, quantization: r.quant, model_publisher: "Org", artifact_publisher: "", sources: [] }
        : undefined,
      categoryScores: r.categoryScores,
      agentId: r.agentMetrics?.agent_id ?? null,
      agentMetrics: r.agentMetrics,
      sampleCount: r.sampleCount,
      launchConfig: r.tuning ? { tuning: r.tuning } : null,
    }));
}

function arbRowList(prefix: string, maxLength: number, sampleCountArb: fc.Arbitrary<number | null>) {
  return fc
    .integer({ min: 0, max: maxLength })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => arbBenchmarkRow(`${prefix}-${i}`, sampleCountArb))));
}

function primaryMetricValue(row: BenchmarkRow, key: SortKey): number | null {
  if (key === "pass_rate") return row.passRate;
  if (key === "speed") return row.speed;
  if (key === "tuning_gain") return row.launchConfig?.tuning?.gain_pct ?? null;
  if (key === "memory") return memoryFootprint(row);
  if (key === "latency") return row.latencyP50Ms;
  if (isOsOpsSortKey(key)) return osOpsPassRate(row.categoryScores, key);
  if (isAgentSortKey(key)) return agentSortMetricValue(row.agentMetrics, key);
  if (!row.date) return null;
  const ms = Date.parse(row.date);
  return Number.isNaN(ms) ? null : ms;
}

const arbUnknownToken = fc.oneof(
  fc.constantFrom("", "   ", "\t\n", "---", "___", "..."),
  fc
    .tuple(
      fc.constantFrom("", " ", "  ", "\t"),
      fc.constantFrom("unknown", "UNKNOWN", "Unknown", "uNkNoWn"),
      fc.option(
        fc.tuple(
          fc.constantFrom("-", "_", " ", "  ", "/"),
          fc.constantFrom("hardware", "HARDWARE", "Hardware", "HaRdWaRe"),
        ),
        { nil: null },
      ),
      fc.constantFrom("", " ", "  "),
    )
    .map(([pre, u, suffix, post]) => `${pre}${u}${suffix ? `${suffix[0]}${suffix[1]}` : ""}${post}`),
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("WEB-14-01: hardware_canonicalization_and_null_last_sorting", () => {
  it("normalizes arbitrary hardware strings idempotently into non-empty lowercase keys without outer hyphens", () => {
    const arbLabel = fc.oneof(
      fc.string({ maxLength: 60 }),
      fc.constantFrom("  Apple M4 Max 64GB  ", "---RTX_4090---", "华为 Ascend 910B", "!!!", ""),
    );

    fc.assert(
      fc.property(arbLabel, (label) => {
        const key = normalizeHardwareKey(label);
        expect(key.length).toBeGreaterThan(0);
        expect(key).toBe(key.toLowerCase());
        expect(key.startsWith("-")).toBe(false);
        expect(key.endsWith("-")).toBe(false);
        expect(normalizeHardwareKey(key)).toBe(key);
      }),
    );
  });

  it("unifies hardware_class and hardware_label in buildHardwareIndex and deduplicates hardwareOptions", () => {
    const arbProfile = fc.constantFrom(...KNOWN_HW_PROFILES);

    fc.assert(
      fc.property(
        fc.array(arbProfile, { maxLength: 12 }),
        fc.array(arbProfile, { maxLength: 12 }),
        fc.array(arbProfile, { maxLength: 12 }),
        (offProfiles, subProfiles, aggProfiles) => {
          const officialEntries = offProfiles.map((p, i) => official({ id: `o-${i}`, hardware_label: p.hwLabel }));
          const subEntries = subProfiles.map((p, i) =>
            submission({ id: i + 1, hardware_class: p.hwClass, hardware_label: p.hwLabel }),
          );
          const aggEntries = aggProfiles.map((p, i) => aggregate({ artifact_id: `agg-${i}`, hardware_class: p.hwClass }));

          const hw = buildHardwareIndex(officialEntries, subEntries, aggEntries);
          for (const sub of subEntries) {
            expect(hw.resolve(sub.hardware_class)).toBe(hw.resolve(sub.hardware_label));
          }

          const primaryRows = [
            ...officialEntries.map((e) => officialToRow(e, hw)),
            ...subEntries.map((s) => submissionToRow(s, undefined, hw)),
          ];
          const aggRows = aggEntries.map((a) => aggregateToRow(a, undefined, hw));
          const allRows = [...primaryRows, ...aggRows];

          const options = hardwareOptions(allRows, hw);
          const keys = options.map((opt) => opt.key);
          expect(new Set(keys).size).toBe(keys.length);
          expect(options.reduce((sum, opt) => sum + opt.count, 0)).toBe(allRows.length);
          for (const opt of options) expect(opt.count).toBeGreaterThan(0);

          const withFallback = hardwareOptions(primaryRows, hw, aggRows);
          expect(new Set(withFallback.map((o) => o.key)).size).toBe(withFallback.length);
        },
      ),
    );
  });

  it("sorts rows as an idempotent permutation with nulls strictly last under both asc and desc", () => {
    const arbSort = fc.record<BenchmarkSort>({
      key: fc.constantFrom<SortKey>(...SORT_KEYS),
      dir: fc.constantFrom<SortDir>("asc", "desc"),
    });

    fc.assert(
      fc.property(arbRowList("row", 25, fc.constant(null)), arbSort, (rows, sort) => {
        const snapshot = [...rows];
        const sorted = sortRows(rows, sort);
        const cmp = compareRows(sort);

        expect(rows).toEqual(snapshot);
        expect(sorted).toHaveLength(rows.length);
        expect(sorted.map((r) => r.key).sort()).toEqual(rows.map((r) => r.key).sort());
        expect(sortRows(sorted, sort)).toEqual(sorted);

        let seenNull = false;
        let prevNonNull: number | null = null;
        for (const row of sorted) {
          expect(cmp(row, row)).toBe(0);
          const val = primaryMetricValue(row, sort.key);
          if (val === null) {
            seenNull = true;
            continue;
          }
          expect(seenNull).toBe(false);
          if (prevNonNull !== null) {
            if (sort.dir === "asc") expect(prevNonNull).toBeLessThanOrEqual(val + 1e-9);
            else expect(prevNonNull).toBeGreaterThanOrEqual(val - 1e-9);
          }
          prevNonNull = val;
        }
      }),
    );
  });
});

describe("WEB-27-01: submission_meta_fallback_and_catalog_precedence", () => {
  const arbMaybeField = fc.oneof(
    fc.constantFrom(null, undefined, "", "   ", "\t\n"),
    fc
      .tuple(
        fc.constantFrom("", "  "),
        fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._ -]{0,18}[A-Za-z0-9]$/),
        fc.constantFrom("", "  "),
      )
      .map(([a, b, c]) => `${a}${b}${c}`),
  );

  const arbCatalogMeta: fc.Arbitrary<CatalogArtifactMeta> = fc.record({
    title: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 -]{1,18}$/),
    quantization: fc.constantFrom("", "Q4_K_M", "Q8_0"),
    model_publisher: fc.constantFrom("", "Qwen", "Google"),
    artifact_publisher: fc.constantFrom("", "Unsloth"),
    sources: fc.constant([]),
  });

  it("prefers catalogMeta unchanged, returns undefined for all-blank submitted identity, and trims submitted fallback", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z0-9][a-z0-9._-]{1,20}$/),
        arbMaybeField,
        arbMaybeField,
        arbMaybeField,
        fc.option(arbCatalogMeta, { nil: undefined }),
        (artifactId, modelTitle, modelQuant, modelPub, catalogMeta) => {
          const identity: SubmittedModelIdentity = {
            artifact_id: artifactId,
            model_title: modelTitle,
            model_quantization: modelQuant,
            model_publisher: modelPub,
          };
          const resolved = resolveSubmissionMeta(identity, catalogMeta);
          const row = submissionToRow(submission(identity), catalogMeta, EMPTY_HW);

          if (catalogMeta) {
            expect(resolved).toBe(catalogMeta);
            expect(row.meta).toBe(catalogMeta);
            return;
          }

          const title = modelTitle?.trim() ?? "";
          const quantization = modelQuant?.trim() ?? "";
          const publisher = modelPub?.trim() ?? "";
          if (!title && !quantization && !publisher) {
            expect(resolved).toBeUndefined();
            expect(row.meta).toBeUndefined();
            return;
          }

          const expected: CatalogArtifactMeta = {
            title: title || artifactId, quantization, model_publisher: publisher, artifact_publisher: "", sources: [],
          };
          expect(resolved).toEqual(expected);
          expect(row.meta).toEqual(expected);
        },
      ),
    );
  });
});

describe("WEB-31-01: resolve_submission_meta_partial_identity_and_svg_column_fallback", () => {
  it("retains submitted quantization or publisher with artifact_id as title even when model_title is blank", () => {
    const arbMaybeNonBlank = fc.oneof(
      fc.constantFrom(null, undefined, "", "   "),
      fc.stringMatching(/^ {0,2}[A-Za-z0-9][A-Za-z0-9._-]{0,14} {0,2}$/),
    );
    const arbPartialIdentity = fc
      .record({
        artifact_id: fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{1,20}$/),
        model_title: fc.constantFrom(null, undefined, "", "   ", "\t"),
        model_quantization: arbMaybeNonBlank,
        model_publisher: arbMaybeNonBlank,
      })
      .filter((row) => (row.model_quantization?.trim() ?? "") !== "" || (row.model_publisher?.trim() ?? "") !== "");

    fc.assert(
      fc.property(arbPartialIdentity, (row) => {
        expect(resolveSubmissionMeta(row, undefined)).toEqual({
          title: row.artifact_id,
          quantization: row.model_quantization?.trim() ?? "",
          model_publisher: row.model_publisher?.trim() ?? "",
          artifact_publisher: "",
          sources: [],
        });
      }),
    );
  });

  it("retries fetchPublicBenchmarkSvgsCursor with legacy columns on 42703/missing-column errors and rethrows non-schema errors", async () => {
    const arbScenario = fc.oneof(
      fc
        .oneof(
          fc
            .constantFrom("model_title", "model_quantization", "model_publisher")
            .map((col) => ({ code: "42703", message: `column public_benchmark_svgs.${col} does not exist` })),
          fc.constant({ code: "42703", message: "SQLSTATE 42703 undefined column" }),
        )
        .map((err) => ({ kind: "missing_col" as const, err })),
      fc
        .record({
          code: fc.constantFrom("42501", "57014", "PGRST301"),
          message: fc.constantFrom("permission denied for view", "statement timeout", "JWT expired"),
        })
        .map((err) => ({ kind: "non_schema" as const, err })),
    );

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-anon-key");

    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.integer({ min: 1, max: 24 }),
        fc.integer({ min: 0, max: 5 }),
        arbScenario,
        async (hasCursor, pageSize, rowCount, scenario) => {
          const cursor = hasCursor ? { verifiedAt: "2026-12-01T00:00:00Z", submissionId: 100, caseId: "pelican-0" } : null;
          const expectedRows = Array.from({ length: rowCount }, (_, i) => ({
            submission_id: i + 1, case_id: `pelican-${i}`, svg: "<svg/>", artifact_id: `model-${i}`,
          }));
          const selects: string[] = [];

          vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
            const url = new URL(input instanceof Request ? input.url : String(input));
            const select = url.searchParams.get("select") ?? "";
            selects.push(select);
            if (scenario.kind === "non_schema" || select.includes("model_title")) {
              return Response.json(scenario.err, { status: 400 });
            }
            const range = rowCount > 0 ? `0-${rowCount - 1}/${rowCount}` : "*/0";
            return Response.json(expectedRows, { headers: { "Content-Range": range } });
          });

          if (scenario.kind === "missing_col") {
            const result = await fetchPublicBenchmarkSvgsCursor({ pageSize, cursor });
            expect(selects).toHaveLength(2);
            expect(selects[0]).toContain("model_title");
            expect(selects[1]).not.toContain("model_title");
            expect(result.rows).toEqual(expectedRows);
            expect(result.total).toBe(hasCursor ? null : rowCount);
          } else {
            await expect(fetchPublicBenchmarkSvgsCursor({ pageSize, cursor })).rejects.toThrow(scenario.err.message);
            expect(selects).toHaveLength(1);
          }
        },
      ),
    );
  });
});

describe("WEB-56-01: unknown_hardware_isolation_across_index_aggregates_and_summary", () => {
  it("detects unknown-hardware variants and isolates them across index, aggregates, submissions, and summary", () => {
    const arbKnown = fc.constantFrom(...KNOWN_HW_PROFILES);

    fc.assert(
      fc.property(arbUnknownToken, arbKnown, (unknownToken, known) => {
        expect(isUnknownHardware(unknownToken)).toBe(true);
        expect(isUnknownHardware(unknownToken, known.hwLabel)).toBe(true);
        if (unknownToken.trim() !== "") expect(isUnknownHardware(known.hwClass, unknownToken)).toBe(true);
        expect(isUnknownHardware(known.hwClass)).toBe(false);
        expect(isUnknownHardware(known.hwClass, null)).toBe(false);
        expect(isUnknownHardware(known.hwClass, "")).toBe(false);
        expect(isUnknownHardware(known.hwClass, "   ")).toBe(false);
        expect(isUnknownHardware(known.hwClass, known.hwLabel)).toBe(false);
      }),
    );

    fc.assert(
      fc.property(
        fc.uniqueArray(arbKnown, { selector: (p) => p.hwClass, minLength: 1, maxLength: 4 }),
        fc.array(arbUnknownToken, { minLength: 1, maxLength: 5 }),
        fc.boolean(),
        (knownProfiles, unknownTokens, mismatchedFirst) => {
          const validSubs = knownProfiles.map((p, i) =>
            submission({ id: i + 1, hardware_class: p.hwClass, hardware_label: p.hwLabel }),
          );
          const mismatchedUnknownSubs = unknownTokens.map((tok, i) => {
            const p = knownProfiles[i % knownProfiles.length]!;
            const variant = i % 3;
            if (variant === 0) return submission({ id: 100 + i, hardware_class: tok, hardware_label: p.hwLabel });
            if (variant === 1) {
              return submission({ id: 100 + i, hardware_class: p.hwClass, hardware_label: tok.trim() || "Unknown Hardware" });
            }
            return submission({ id: 100 + i, hardware_class: tok, hardware_label: "Unknown Hardware" });
          });
          const unlabeledOnlySub = submission({
            id: 999,
            hardware_class: "rtx-4090-24gb",
            hardware_label: "Unknown Hardware",
          });

          const submissions = mismatchedFirst
            ? [...mismatchedUnknownSubs, unlabeledOnlySub, ...validSubs]
            : [...validSubs, unlabeledOnlySub, ...mismatchedUnknownSubs];
          const aggregates = [
            ...knownProfiles.map((p, i) => aggregate({ artifact_id: `k-${i}`, hardware_class: p.hwClass })),
            ...unknownTokens.map((tok, i) => aggregate({ artifact_id: `u-${i}`, hardware_class: tok })),
            aggregate({ artifact_id: "rtx-preserved", hardware_class: "rtx-4090-24gb" }),
          ];

          const hw = buildHardwareIndex([], submissions, aggregates);
          for (const p of knownProfiles) {
            const resolvedClass = hw.resolve(p.hwClass);
            expect(isUnknownHardware(resolvedClass)).toBe(false);
            expect(resolvedClass).toBe(normalizeHardwareKey(p.hwLabel));
          }
          for (const tok of unknownTokens) expect(isUnknownHardware(hw.resolve(tok))).toBe(true);
          expect(isUnknownHardware(hw.resolve("rtx-4090-24gb"))).toBe(false);

          const filteredAggs = filterAggregateRows(aggregates, {}, hw);
          expect(filteredAggs.some((r) => isUnknownHardware(r.hardwareKey, r.hardwareLabel))).toBe(false);
          expect(filteredAggs).toHaveLength(knownProfiles.length + 1);

          const unknownRows = [...mismatchedUnknownSubs, unlabeledOnlySub].map((s) =>
            submissionToRow(s, undefined, hw),
          );
          for (const row of unknownRows) {
            expect(row.hardwareKey).toBe("unknown-hardware");
            expect(row.hardwareLabel).toBe("Unknown Hardware");
          }

          const knownRows = validSubs.map((s) => submissionToRow(s, undefined, hw));
          expect(summarize([], [...knownRows, ...unknownRows]).hardwareCount).toBe(knownProfiles.length);
        },
      ),
    );
  });
});

describe("WEB-63-04: summarize_null_tab_counts_and_aggregate_sample_summing", () => {
  it("preserves null counts for unloaded tabs, sums aggregate sampleCounts, and picks exact extrema", () => {
    const arbOfficialList = fc.option(arbRowList("off", 16, fc.constant(null)), { nil: null });
    const arbCommunityList = fc.option(
      arbRowList("com", 16, fc.option(fc.integer({ min: 1, max: 50 }), { nil: null })),
      { nil: null },
    );
    const arbCommunityKind = fc.option(fc.constantFrom("submissions" as const, "aggregates" as const), { nil: undefined });

    fc.assert(
      fc.property(arbOfficialList, arbCommunityList, arbCommunityKind, (offRows, comRows, communityKind) => {
        const summary = summarize(offRows, comRows, communityKind ? { communityKind } : undefined);
        const expectedOfficialCount = offRows === null ? null : offRows.reduce((s, r) => s + (r.sampleCount ?? 1), 0);
        const expectedCommunityCount = comRows === null ? null : comRows.reduce((s, r) => s + (r.sampleCount ?? 1), 0);
        const expectedTotalRuns =
          offRows === null && comRows === null ? null : (expectedOfficialCount ?? 0) + (expectedCommunityCount ?? 0);

        expect(summary.officialCount).toBe(expectedOfficialCount);
        expect(summary.communityCount).toBe(expectedCommunityCount);
        expect(summary.totalRuns).toBe(expectedTotalRuns);

        if (communityKind === "aggregates") {
          expect(summary.communityGroupCount).toBe(comRows === null ? null : comRows.length);
        } else if (communityKind === "submissions") {
          expect(summary.communityGroupCount).toBeNull();
        } else {
          const inferredAggs = comRows !== null && comRows.length > 0 && comRows.every((r) => r.sampleCount !== null);
          expect(summary.communityGroupCount).toBe(inferredAggs ? comRows.length : null);
        }

        const all = [...(offRows ?? []), ...(comRows ?? [])];
        const passRates = all.map((r) => r.passRate).filter((v): v is number => v !== null);
        const speeds = all.map((r) => r.speed).filter((v): v is number => v !== null);
        const footprints = all.map((r) => memoryFootprint(r)).filter((v): v is number => v !== null && v > 0);
        const latencies = all.map((r) => r.latencyP50Ms).filter((v): v is number => v !== null);

        expect(summary.bestPass?.rate).toBe(passRates.length > 0 ? Math.max(...passRates) : undefined);
        expect(summary.bestSpeed?.tps).toBe(speeds.length > 0 ? Math.max(...speeds) : undefined);
        expect(summary.lowestMemory?.bytes).toBe(footprints.length > 0 ? Math.min(...footprints) : undefined);
        expect(summary.bestLatency?.ms).toBe(latencies.length > 0 ? Math.min(...latencies) : undefined);

        for (const osKey of OS_OPS_KEYS) {
          const osRates = all.map((r) => osOpsPassRate(r.categoryScores, osKey)).filter((v): v is number => v !== null);
          expect(summary.bestOsPass[osKey]?.rate).toBe(osRates.length > 0 ? Math.max(...osRates) : undefined);
        }

        const tunedRows = all.filter((r) => Boolean(r.launchConfig?.tuning));
        const exactRows = tunedRows.filter((r) => r.launchConfig?.tuning?.answer_class === "exact");
        expect(summary.tunedCount).toBe(tunedRows.length);
        expect(summary.exactTunedCount).toBe(exactRows.length);
        const exactGains = exactRows
          .map((r) => r.launchConfig?.tuning?.gain_pct)
          .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
        const anyGains = tunedRows
          .map((r) => r.launchConfig?.tuning?.gain_pct)
          .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
        const expectedBestGain =
          exactGains.length > 0
            ? Math.max(...exactGains)
            : anyGains.length > 0
              ? Math.max(...anyGains)
              : null;
        expect(summary.bestTunedGain?.gainPct).toBe(expectedBestGain ?? undefined);
      }),
    );
  });
});
