import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildModelHomepageUrl,
  matchesArtifactSearch,
  matchesModelHostSource,
  type ArtifactSearchMeta,
  type ModelHostLink,
} from "@/modules/community/catalog-sources";
import {
  fetchPublicBenchmarks,
  resetPublicBenchmarksCacheForTests,
} from "@/modules/community/client-api";
import { fetchPublicUserSubmissionsPaged } from "@/modules/community/client-paging-api";
import {
  fetchOfficialCatalogBrowser,
  fetchOfficialCatalogData,
  parseOfficialCatalogBundle,
  parseOfficialCatalogMeta,
} from "@/modules/community/official-catalog";
import { AGENT_COMPLETION_STATUSES } from "@/modules/community/agent-interaction";
import { isDisallowedAgentInteractionRecord, SVG_SUITE } from "@/modules/community/suites";

import { handlePublicBenchmarksRequest } from "../../supabase/functions/public-benchmarks/handler";
import { aggregate, submission } from "../benchmark-test-fixtures";

const ALL_SUITES = ["zh-core", "agent-interaction", "zh-os-ops", "zh-smoke", SVG_SUITE] as const;

const arbArtifactId = fc.oneof(
  fc.constant("model-smollm2-135m"),
  fc.constant("MODEL-SMOLLM2-135M"),
  fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{1,24}$/),
);

const arbRate = fc.integer({ min: 0, max: 10_000 }).map((n) => n / 10_000);
const arbSpeed = fc.integer({ min: 1, max: 50_000 }).map((n) => n / 100);

const arbRawEvidenceEntry = fc.record({
  engine: fc.constantFrom("llama-cpp", "mlx-lm", "vllm", "ollama", "splash"),
  backends: fc.subarray(["metal", "cuda", "vulkan", "cpu"], { minLength: 0, maxLength: 2 }),
  suite: fc.constantFrom(...ALL_SUITES), bundle_version: fc.constantFrom("3.1.0", "2.0.0", "1.0.0", "2026.1"),
  scorer_version: fc.constantFrom("phase2.v3", "phase2.v2"), reasoning_mode: fc.constantFrom("off", "on"),
  speed_metric: fc.constantFrom("decode_tps", "output_tps"), speed_tps: fc.option(arbSpeed, { nil: null }),
  passed: fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }),
  total: fc.option(fc.integer({ min: 1, max: 100 }), { nil: null }),
  pass_rate: fc.option(arbRate, { nil: null }),
  hardware_label: fc.constantFrom("Apple M4 Max 64GB", "NVIDIA RTX 4090 24GB", "AMD RX 7900 XTX"),
  measured_at: fc.constant("2026-12-10T00:00:00Z"),
  agent_status: fc.option(fc.constantFrom(...AGENT_COMPLETION_STATUSES), { nil: null }),
}).map(({ agent_status, ...entry }) =>
  entry.suite === "agent-interaction" && agent_status !== null
    ? {
        ...entry, agent_id: "dima",
        agent_metrics: {
          agent_id: "dima", agent_version: "0.4.2", protocol_mode: "native_chat", scenario_id: "agent-radix-kv-v2",
          context_tier: 204800, actual_context_min_tokens: 131072, actual_context_median_tokens: 163840,
          actual_context_max_tokens: 196608, sweet_spot_reached: true, cold_prefill_tps: 400, cold_ttft_s: 30,
          prefill_source: "engine", warm_ttft_p50_ms: 800, warm_ttft_p95_ms: 1400, incremental_prefill_tps: null,
          cache_hit_rate: 0.85, agent_prefix_stability: 0.9, decode_tps_median: 40, decode_curve: [],
          primary_turns: 10, total_tool_calls: 12, valid_tool_call_rate: 0.9, protocol_errors: 0,
          compaction_count: 0, completion_status: agent_status, wall_time_s: 120, model_time_s: 100, agent_overhead_s: 20,
        },
      }
    : entry,
);

const arbCleanRepoSegment = fc
  .stringMatching(/^[a-z0-9][a-z0-9._-]{1,12}$/)
  .filter((s) => {
    const low = s.toLowerCase();
    return s !== "." && s !== ".." && !low.includes("hf") && !low.includes("hu") && !low.includes("ms") && !low.includes("mode");
  });

const arbCleanRepo = fc.tuple(arbCleanRepoSegment, arbCleanRepoSegment).map(([o, n]) => `${o}/${n}`);

function prefixes(word: string, minLen: number): string[] {
  return Array.from({ length: word.length - minLen + 1 }, (_, i) => word.slice(0, minLen + i));
}

function substrings(word: string, minLen: number): string[] {
  const out = new Set<string>();
  for (let start = 0; start < word.length; start++) {
    for (let end = start + minLen; end <= word.length; end++) out.add(word.slice(start, end));
  }
  return [...out];
}

const HF_ALIASES = [...new Set(["hf", ...prefixes("huggingface", 2), ...prefixes("hugging face", 2)])];
const MS_ALIASES = [...new Set(["ms", ...prefixes("modelscope", 4), ...substrings("魔搭社区", 2)])];

afterEach(() => {
  resetPublicBenchmarksCacheForTests();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("WEB-18-01: official_catalog_bundle_preserves_all_valid_artifacts", () => {
  it("preserves every valid evidence object across all artifact IDs (including model-smollm2-135m) in monotonic order", () => {
    const arbEvidenceItem = fc.oneof(
      { weight: 5, arbitrary: arbRawEvidenceEntry },
      { weight: 1, arbitrary: fc.constantFrom(null, undefined, "bad", 42, [], {}, { engine: "unknown" }) },
    );

    const arbEvidenceDict = fc
      .dictionary(arbArtifactId, fc.array(arbEvidenceItem, { minLength: 1, maxLength: 4 }), {
        minKeys: 1,
        maxKeys: 12,
      })
      .chain((dict) =>
        fc
          .tuple(
            fc.boolean(),
            fc.boolean(),
            fc.array(arbRawEvidenceEntry, { minLength: 1, maxLength: 2 }),
            fc.array(arbRawEvidenceEntry, { minLength: 1, maxLength: 2 }),
          )
          .map(([includeLower, includeUpper, lowerEntries, upperEntries]) => ({
            ...dict,
            ...(includeLower ? { "model-smollm2-135m": lowerEntries } : {}),
            ...(includeUpper ? { "MODEL-SMOLLM2-135M": upperEntries } : {}),
          })),
      );

    fc.assert(
      fc.property(arbEvidenceDict, (evidence) => {
        const catalog = {
          models: Object.keys(evidence).map((id) => ({
            title: `Title ${id}`,
            publisher: "TestOrg",
            artifacts: [{ id, quantization: "Q4_K_M", publisher: "QuantOrg" }],
          })),
        };

        const rows = parseOfficialCatalogBundle({ catalog, evidence });
        const expectedPerArtifact = new Map<string, number>();
        let expectedTotal = 0;
        for (const [id, rawList] of Object.entries(evidence)) {
          const validCount = rawList.filter((item) => {
            if (item === null || typeof item !== "object" || Array.isArray(item)) return false;
            const rec = item as {
              engine?: unknown; suite?: unknown; bundle_version?: unknown;
              passed?: unknown; total?: unknown; pass_rate?: unknown;
              agent_metrics?: { scenario_id?: string; completion_status?: string };
            };
            if (typeof rec.engine !== "string" || rec.engine.trim().toLowerCase() === "unknown" || rec.engine.trim().length === 0) return false;
            const suite = typeof rec.suite === "string" && rec.suite.trim() ? rec.suite.trim() : "zh-core";
            const bver = typeof rec.bundle_version === "string" && rec.bundle_version.trim() ? rec.bundle_version.trim() : "3.1.0";
            const rawPassed = typeof rec.passed === "number" && Number.isInteger(rec.passed) && rec.passed >= 0 ? rec.passed : null;
            const rawTotal = typeof rec.total === "number" && Number.isInteger(rec.total) && rec.total >= 0 ? rec.total : null;
            const invalidCounts = rawPassed !== null && rawTotal !== null && rawPassed > rawTotal;
            const passed = invalidCounts ? null : rawPassed;
            const total = invalidCounts ? null : rawTotal;
            const passRate = typeof rec.pass_rate === "number" && Number.isFinite(rec.pass_rate) && rec.pass_rate >= 0 && rec.pass_rate <= 1
              ? rec.pass_rate
              : passed !== null && total !== null && total > 0 ? passed / total : null;
            return !isDisallowedAgentInteractionRecord({
              suite, bundleVersion: bver, scenarioId: rec.agent_metrics?.scenario_id ?? null,
              completionStatus: rec.agent_metrics?.completion_status ?? null, passed, total, passRate,
            });
          }).length;
          expectedPerArtifact.set(id, validCount);
          expectedTotal += validCount;
        }

        expect(rows).toHaveLength(expectedTotal);
        for (const row of rows) {
          expect(isDisallowedAgentInteractionRecord({
            suite: row.suite, bundleVersion: row.bundle_version, scenarioId: row.agent_metrics?.scenario_id,
            completionStatus: row.agent_metrics?.completion_status, passed: row.passed, total: row.total, passRate: row.pass_rate,
          })).toBe(false);
          if (row.speed_tps !== null) expect(row.speed_tps).toBeGreaterThanOrEqual(0);
          if (row.decode_tps !== null) expect(row.decode_tps).toBeGreaterThanOrEqual(0);
          if (row.output_tps !== null) expect(row.output_tps).toBeGreaterThanOrEqual(0);
          if (row.pass_rate !== null) {
            expect(row.pass_rate).toBeGreaterThanOrEqual(0);
            expect(row.pass_rate).toBeLessThanOrEqual(1);
          }
          if (row.passed !== null && row.total !== null) {
            expect(row.passed).toBeLessThanOrEqual(row.total);
          }
          if (row.context_size !== null) expect(row.context_size).toBeGreaterThan(0);
        }
        for (const [id, count] of expectedPerArtifact.entries()) {
          expect(rows.filter((r) => r.artifact_id === id)).toHaveLength(count);
        }

        for (let i = 0; i < rows.length - 1; i++) {
          const a = rows[i]!;
          const b = rows[i + 1]!;
          if (a.pass_rate === null) expect(b.pass_rate).toBeNull();
          else if (b.pass_rate !== null) expect(a.pass_rate - b.pass_rate).toBeGreaterThanOrEqual(-1e-9);

          const rateTied =
            (a.pass_rate === null && b.pass_rate === null) ||
            (a.pass_rate !== null && b.pass_rate !== null && Math.abs(a.pass_rate - b.pass_rate) <= 1e-9);
          if (!rateTied) continue;

          if (a.speed_tps === null) expect(b.speed_tps).toBeNull();
          else if (b.speed_tps !== null) expect(a.speed_tps - b.speed_tps).toBeGreaterThanOrEqual(-1e-9);

          const speedTied =
            (a.speed_tps === null && b.speed_tps === null) ||
            (a.speed_tps !== null && b.speed_tps !== null && Math.abs(a.speed_tps - b.speed_tps) <= 1e-9);
          if (!speedTied) continue;

          expect(a.artifact_id.localeCompare(b.artifact_id)).toBeLessThanOrEqual(0);
        }
      }),
    );
  });
});

describe("WEB-19-01: official_catalog_meta_independent_of_evidence", () => {
  it("extracts identical complete catalog metadata regardless of evidence presence or contents", () => {
    const arbMaybeBlankTitle = fc.oneof(
      fc.constantFrom("", "   ", "\t", null, undefined),
      fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,20}$/),
    );
    const arbCatalogArtifact = (id: string) =>
      fc.record({
        id: fc.constantFrom(id, `  ${id}  `),
        quantization: fc.constantFrom("", "Q4_K_M", "Q8_0", "  IQ4_XS  "),
        publisher: fc.constantFrom("", "Unsloth", "ggml-org", "  PrismML "),
        sources: fc.option(
          fc.record({
            hf: fc.option(arbCleanRepo.map((repo) => ({ repo })), { nil: undefined }),
            modelscope: fc.option(arbCleanRepo.map((repo) => ({ repo })), { nil: undefined }),
          }),
          { nil: undefined },
        ),
      });

    const arbCatalog = fc
      .uniqueArray(fc.stringMatching(/^[a-z0-9][a-z0-9._-]{1,18}$/), { minLength: 1, maxLength: 10 })
      .chain((ids) =>
        fc.tuple(
          ...ids.map((id) =>
            fc.record({
              title: arbMaybeBlankTitle,
              publisher: fc.constantFrom("", "Qwen", "Google", "  Meta  "),
              artifacts: fc.tuple(arbCatalogArtifact(id)).map(([art]) => [art]),
            }),
          ),
        ),
      )
      .map((models) => ({ models }));

    const arbEvidence = fc.oneof(
      fc.constant({}),
      fc.dictionary(arbArtifactId, fc.array(arbRawEvidenceEntry, { minLength: 1, maxLength: 2 }), { maxKeys: 6 }),
    );

    fc.assert(
      fc.property(arbCatalog, arbEvidence, arbEvidence, (catalog, e1, e2) => {
        const meta1 = parseOfficialCatalogMeta({ catalog, evidence: e1 });
        expect(meta1).toEqual(parseOfficialCatalogMeta({ catalog, evidence: e2 }));
        expect(meta1).toEqual(parseOfficialCatalogMeta({ catalog }));

        for (const model of catalog.models) {
          const rawTitle = typeof model.title === "string" ? model.title.trim() : "";
          for (const art of model.artifacts) {
            const trimmedId = art.id.trim();
            const entry = meta1[trimmedId];
            expect(entry).toMatchObject({ title: rawTitle || trimmedId });
            expect(entry!.title.trim().length).toBeGreaterThan(0);
            expect(entry!.title).toBe(rawTitle || trimmedId);
            expect(entry!.quantization).toBe(art.quantization.trim());
            expect(entry!.artifact_publisher).toBe(art.publisher.trim());
            expect(entry!.model_publisher).toBe(model.publisher.trim());
          }
        }
      }),
    );
  });
});

describe("WEB-29-01: pelican_suite_excluded_from_public_benchmarks", () => {
  it("excludes zh-svg-pelican from official catalog benchmarks while preserving non-pelican rows and pelican artifactMeta", async () => {
    const arbMixedEvidence = fc.array(
      fc.record({
        artifactId: fc.constantFrom("model-a", "model-b", "model-pelican-only"),
        entry: arbRawEvidenceEntry,
      }),
      { minLength: 1, maxLength: 25 },
    );

    await fc.assert(
      fc.asyncProperty(arbMixedEvidence, async (items) => {
        const evidence: Record<string, unknown[]> = {
          "model-pelican-only": [{ suite: SVG_SUITE, engine: "llama-cpp", backends: ["metal"], speed_tps: 42 }],
        };
        for (const { artifactId, entry } of items) {
          evidence[artifactId] = [...(evidence[artifactId] ?? []), entry];
        }

        const bundle = {
          catalog: {
            models: [
              { title: "Model A", publisher: "OrgA", artifacts: [{ id: "model-a", quantization: "Q4_K_M" }] },
              { title: "Model B", publisher: "OrgB", artifacts: [{ id: "model-b", quantization: "Q8_0" }] },
              { title: "Pelican Only", publisher: "OrgP", artifacts: [{ id: "model-pelican-only", quantization: "Q4_K_M" }] },
            ],
          },
          evidence,
        };

        const rawJson = JSON.stringify(bundle);
        const fetchImpl = (async () => new Response(rawJson, { status: 200 })) as typeof fetch;
        const expectedNonPelican = parseOfficialCatalogBundle(bundle).filter((row) => row.suite !== SVG_SUITE);

        const data = await fetchOfficialCatalogData({ bundleUrl: "https://catalog.test/catalog.bundle.json", fetchImpl });
        expect(data.benchmarks.some((row) => row.suite === SVG_SUITE)).toBe(false);
        expect(data.benchmarks).toEqual(expectedNonPelican);
        expect(data.artifactMeta["model-pelican-only"]?.title).toBe("Pelican Only");

        const browser = await fetchOfficialCatalogBrowser({ bundleUrl: "https://catalog.test/catalog.bundle.json", fetchImpl });
        if (expectedNonPelican.length === 0) {
          expect(browser).toBeNull();
        } else {
          expect(browser).not.toBeNull();
          expect(browser!.benchmarks.some((row) => row.suite === SVG_SUITE)).toBe(false);
          expect(browser!.benchmarks).toEqual(expectedNonPelican);
          expect(browser!.artifactMeta["model-pelican-only"]?.title).toBe("Pelican Only");
        }
      }),
    );
  });

  it("applies suite=neq.zh-svg-pelican and excludes pelican rows across client-api and public-benchmarks Edge Function", async () => {
    const arbSuite = fc.oneof(
      { weight: 2, arbitrary: fc.constant(SVG_SUITE) },
      { weight: 3, arbitrary: fc.constantFrom("zh-core", "agent-interaction", "zh-os-ops", "zh-smoke") },
    );

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-anon-key");

    await fc.assert(
      fc.asyncProperty(
        fc.array(arbSuite, { minLength: 1, maxLength: 15 }),
        fc.array(arbSuite, { minLength: 1, maxLength: 15 }),
        async (aggSuites, subSuites) => {
          resetPublicBenchmarksCacheForTests();
          const aggregates = aggSuites.map((suite, i) => aggregate({ artifact_id: `model-${i}`, suite }));
          const submissions = subSuites.map((suite, i) => submission({ id: i + 1, artifact_id: `model-${i}`, suite }));
          const expectedAggs = aggregates.filter((r) => r.suite !== SVG_SUITE);
          const expectedSubs = submissions.filter((r) => r.suite !== SVG_SUITE);

          const clientUrls: URL[] = [];
          vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
            const url = new URL(input instanceof Request ? input.url : String(input));
            if (url.pathname.endsWith("/functions/v1/public-benchmarks")) {
              return new Response("edge unavailable", { status: 503 });
            }
            clientUrls.push(url);
            const suiteFilter = url.searchParams.get("suite");
            const source = url.pathname.endsWith("/public_community_aggregates") ? aggregates : submissions;
            const rows = source.filter(({ suite }) => suiteFilter !== `neq.${suite}`);
            const range = rows.length > 0 ? `0-${rows.length - 1}/${rows.length}` : "*/0";
            return Response.json(rows, { headers: { "Content-Range": range } });
          });

          const publicBench = await fetchPublicBenchmarks();
          const userSubs = (await fetchPublicUserSubmissionsPaged({ login: "alice" })).items;

          expect(clientUrls.length).toBeGreaterThanOrEqual(3);
          for (const url of clientUrls) expect(url.searchParams.get("suite")).toBe(`neq.${SVG_SUITE}`);
          expect(publicBench.aggregates.some((r) => r.suite === SVG_SUITE)).toBe(false);
          expect(publicBench.submissions.some((r) => r.suite === SVG_SUITE)).toBe(false);
          expect(publicBench.aggregateTotal).toBe(expectedAggs.length);
          expect(publicBench.submissionTotal).toBe(expectedSubs.length);
          expect(userSubs.some((r) => r.suite === SVG_SUITE)).toBe(false);
          expect(userSubs).toHaveLength(expectedSubs.length);

          const edgeUrls: URL[] = [];
          const edgeFetch = (async (input: RequestInfo | URL) => {
            const url = new URL(input instanceof Request ? input.url : String(input));
            edgeUrls.push(url);
            const suiteFilter = url.searchParams.get("suite");
            const source = url.pathname.endsWith("/public_community_aggregates") ? aggregates : submissions;
            const filtered = source.filter(({ suite }) => suiteFilter !== `neq.${suite}`);
            const offset = Number(url.searchParams.get("offset") ?? "0");
            const limit = Number(url.searchParams.get("limit") ?? "1000");
            const slice = filtered.slice(offset, offset + limit);
            const range =
              slice.length > 0 ? `${offset}-${offset + slice.length - 1}/${filtered.length}` : `*/${filtered.length}`;
            return Response.json(slice, { status: 200, headers: { "Content-Range": range } });
          }) as typeof fetch;

          const edgeRes = await handlePublicBenchmarksRequest(
            new Request("https://supabase.example.test/functions/v1/public-benchmarks", { method: "GET" }),
            {
              supabaseUrl: "https://supabase.example.test",
              supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test.sig",
              fetchImpl: edgeFetch,
            },
          );
          expect(edgeRes.status).toBe(200);
          expect(edgeUrls.length).toBeGreaterThanOrEqual(2);
          for (const url of edgeUrls) expect(url.searchParams.get("suite")).toBe(`neq.${SVG_SUITE}`);
          const edgeBody = (await edgeRes.json()) as {
            aggregates: Array<{ suite: string }>;
            submissions: Array<{ suite: string }>;
            aggregateTotal: number;
            submissionTotal: number;
          };
          expect(edgeBody.aggregates.some((r) => r.suite === SVG_SUITE)).toBe(false);
          expect(edgeBody.submissions.some((r) => r.suite === SVG_SUITE)).toBe(false);
          expect(edgeBody.aggregateTotal).toBe(expectedAggs.length);
          expect(edgeBody.submissionTotal).toBe(expectedSubs.length);
        },
      ),
    );
  });
});

describe("WEB-50-01: model_host_source_platform_matching_disambiguation", () => {
  it("disambiguates Hugging Face vs ModelScope aliases cleanly without cross-platform leaks", () => {
    fc.assert(
      fc.property(arbCleanRepo, fc.constantFrom(...HF_ALIASES), fc.constantFrom(...MS_ALIASES), (repo, hfAlias, msAlias) => {
        fc.pre(!repo.toLowerCase().includes(hfAlias) && !repo.toLowerCase().includes(msAlias));

        const hfLink: ModelHostLink = { platform: "huggingface", repo, url: buildModelHomepageUrl("huggingface", repo)! };
        const msLink: ModelHostLink = { platform: "modelscope", repo, url: buildModelHomepageUrl("modelscope", repo)! };

        expect(matchesModelHostSource(hfAlias, hfLink)).toBe(true);
        expect(matchesModelHostSource(hfAlias, msLink)).toBe(false);
        expect(matchesModelHostSource(msAlias, msLink)).toBe(true);
        expect(matchesModelHostSource(msAlias, hfLink)).toBe(false);
      }),
    );
  });

  it("matches any case-insensitive repo substring and propagates matchesModelHostSource into matchesArtifactSearch", () => {
    const arbRepo = fc
      .tuple(fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{1,12}$/), fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{1,16}$/))
      .map(([owner, name]) => `${owner}/${name}`);

    const arbSource = fc
      .tuple(fc.constantFrom<"huggingface" | "modelscope">("huggingface", "modelscope"), arbRepo)
      .map(([platform, repo]): ModelHostLink => ({ platform, repo, url: buildModelHomepageUrl(platform, repo)! }));

    fc.assert(
      fc.property(arbSource, fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 1000 }), (src, s, l) => {
        const lower = src.repo.toLowerCase();
        const start = s % lower.length;
        const len = (l % (lower.length - start)) + 1;
        const sub = lower.slice(start, start + len);

        expect(matchesModelHostSource(sub, src)).toBe(true);
        expect(matchesArtifactSearch(sub, "unrelated-artifact", { sources: [src] })).toBe(true);
      }),
    );

    const arbQuery = fc.oneof(
      fc.constantFrom(...HF_ALIASES, ...MS_ALIASES, "mod", "m", "h", "魔", "qwen", "zz"),
      fc.stringMatching(/^[a-z0-9/_-]{1,10}$/),
    );

    fc.assert(
      fc.property(
        arbQuery,
        fc.stringMatching(/^[a-z0-9-]{3,16}$/),
        fc.record<ArtifactSearchMeta>({
          title: fc.option(fc.stringMatching(/^[A-Za-z0-9 -]{1,16}$/), { nil: undefined }),
          quantization: fc.option(fc.constantFrom("Q4_K_M", "Q8_0", "IQ4_XS"), { nil: undefined }),
          model_publisher: fc.option(fc.constantFrom("Qwen", "Google", "Meta"), { nil: undefined }),
          artifact_publisher: fc.option(fc.constantFrom("Unsloth", "ggml-org"), { nil: undefined }),
          sources: fc.array(arbSource, { maxLength: 3 }),
        }),
        (q, artifactId, meta) => {
          const sourceMatched = (meta.sources ?? []).some((src) => matchesModelHostSource(q, src));
          if (sourceMatched) expect(matchesArtifactSearch(q, artifactId, meta)).toBe(true);

          const otherMatched =
            !q ||
            artifactId.toLowerCase().includes(q) ||
            Boolean(meta.title?.toLowerCase().includes(q)) ||
            Boolean(meta.quantization?.toLowerCase().includes(q)) ||
            Boolean(meta.model_publisher?.toLowerCase().includes(q)) ||
            Boolean(meta.artifact_publisher?.toLowerCase().includes(q));
          if (!otherMatched) expect(matchesArtifactSearch(q, artifactId, meta)).toBe(sourceMatched);
        },
      ),
    );
  });
});
