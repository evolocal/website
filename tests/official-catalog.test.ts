import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { PLATFORM_LOGO_SRC } from "@/components/site/benchmarks-model-cells";
import {
  DEFAULT_CATALOG_META_URL,
  buildModelHomepageUrl,
  fetchOfficialCatalogBrowser,
  fetchOfficialCatalogData,
  fetchOfficialCatalogSha256,
  hasModelPlatform,
  matchesArtifactSearch,
  parseOfficialCatalogBundle,
  parseOfficialCatalogMeta,
  resolveArtifactAuthors,
  resolveCatalogMetaUrl,
} from "@/modules/community/official-catalog";
import { hashPublicContentPayload } from "@/modules/static/public-hash";

describe("parseOfficialCatalogBundle", () => {
  it("extracts official evidence with model metadata, authors, and HF/ModelScope homepage links", () => {
    const bundle = {
      catalog: {
        models: [
          {
            id: "bonsai-2.5",
            title: "Bonsai 2.5 27B",
            publisher: "PrismML",
            artifacts: [
              {
                id: "model-bonsai-2.5-27b-pq2",
                quantization: "PTQ1_0",
                publisher: "PrismML",
                sources: {
                  modelscope: {
                    repo: "prism-ml/Ternary-Bonsai-2.5-27B-GGUF",
                    path: "Ternary-Bonsai-2.5-27B-PQ2_0.gguf",
                  },
                  hf: {
                    repo: "prism-ml/Ternary-Bonsai-2.5-27B-GGUF",
                    path: "Ternary-Bonsai-2.5-27B-PQ2_0.gguf",
                  },
                },
              },
            ],
          },
          {
            id: "qwen3-0.6b",
            title: "Qwen3 0.6B",
            publisher: "Qwen",
            artifacts: [
              {
                id: "model-qwen3-0.6b-q8",
                quantization: "Q8_0",
                publisher: "Unsloth",
                sources: { hf: { repo: "unsloth/Qwen3-0.6B-GGUF", revision: "abcdef0123456789abcdef0123456789abcdef01" } },
              },
            ],
          },
        ],
      },
      evidence: {
        "model-qwen3-0.6b-q8": [
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-core",
            bundle_version: "3.1.0",
            scorer_version: "phase2.v3",
            speed_metric: "decode_tps",
            hardware_label: "Apple M4 16GB",
            passed: 60,
            total: 120,
            speed_tps: 120.5,
            measured_at: "2026-12-08T00:00:00Z",
          },
        ],
        "model-bonsai-2.5-27b-pq2": [
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-core",
            bundle_version: "3.1.0",
            scorer_version: "phase2.v3",
            reasoning_mode: "on",
            speed_metric: "decode_tps",
            hardware_label: "Apple M5 Pro 64GB",
            passed: 79,
            total: 120,
            pass_rate: 0.6583,
            speed_tps: 27.62,
            output_tps: 24.1,
            peak_mem_bytes: 20_547_846_144,
            peak_gpu_mem_bytes: -5,
            latency_p50_ms: 3100.2,
            latency_p95_ms: 4823.7,
            context_size: 8192,
            measured_at: "2026-12-08T06:16:34Z",
          },
        ],
      },
    };

    const rows = parseOfficialCatalogBundle(bundle);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      artifact_id: "model-bonsai-2.5-27b-pq2",
      model_title: "Bonsai 2.5 27B",
      quantization: "PTQ1_0",
      model_publisher: "PrismML",
      artifact_publisher: "PrismML",
      sources: [
        {
          platform: "huggingface",
          repo: "prism-ml/Ternary-Bonsai-2.5-27B-GGUF",
          url: "https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF",
        },
        {
          platform: "modelscope",
          repo: "prism-ml/Ternary-Bonsai-2.5-27B-GGUF",
          url: "https://modelscope.cn/models/prism-ml/Ternary-Bonsai-2.5-27B-GGUF",
        },
      ],
      reasoning_mode: "on",
      pass_rate: 0.6583,
      decode_tps: 27.62,
      output_tps: 24.1,
      peak_mem_bytes: 20_547_846_144,
      peak_gpu_mem_bytes: null,
      latency_p50_ms: 3100.2,
      latency_p95_ms: 4823.7,
      context_size: 8192,
    });
    expect(rows[1]).toMatchObject({
      artifact_id: "model-qwen3-0.6b-q8",
      model_title: "Qwen3 0.6B",
      quantization: "Q8_0",
      model_publisher: "Qwen",
      artifact_publisher: "Unsloth",
      sources: [
        {
          platform: "huggingface",
          repo: "unsloth/Qwen3-0.6B-GGUF",
          url: "https://huggingface.co/unsloth/Qwen3-0.6B-GGUF",
          revision: "abcdef0123456789abcdef0123456789abcdef01",
        },
      ],
      reasoning_mode: "off",
      pass_rate: 0.5,
      decode_tps: 120.5,
      output_tps: null,
      latency_p50_ms: null,
    });
  });

  it("preserves missing metrics as null and handles malformed inputs safely", () => {
    expect(parseOfficialCatalogBundle(null)).toEqual([]);
    const rows = parseOfficialCatalogBundle({
      catalog: { models: [] },
      evidence: {
        "model-x": [
          {
            engine: "mlx-lm",
            backends: ["metal"],
            suite: "zh-svg-pelican",
            bundle_version: "1.0.0",
            hardware_label: "Apple M4 Max",
          },
        ],
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].speed_tps).toBeNull();
    expect(rows[0].pass_rate).toBeNull();
    expect(rows[0].passed).toBeNull();
    expect(rows[0].sources).toEqual([]);
    expect(rows[0].category_scores).toBeNull();
  });

  it("parses category_scores on zh-os-ops entries and tolerates malformed entries without dropping rows", () => {
    const rows = parseOfficialCatalogBundle({
      catalog: { models: [] },
      evidence: {
        "model-os": [
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-os-ops",
            bundle_version: "1.0.0",
            hardware_label: "Apple M4 Max 64GB",
            passed: 23,
            total: 30,
            pass_rate: 23 / 30,
            speed_tps: 60,
            category_scores: {
              os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
              os_linux: { passed: 8, total: 10 },
              os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
              BadKey: { passed: 1, total: 1, pass_rate: 1 },
              os_broken: { passed: 12, total: 10, pass_rate: 1.2 },
            },
          },
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-os-ops",
            bundle_version: "1.0.0",
            hardware_label: "Apple M4 Max 64GB",
            passed: 15,
            total: 30,
            speed_tps: 55,
            category_scores: "not-an-object",
          },
        ],
      },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0].category_scores).toEqual({
      os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
      os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
      os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
    });
    expect(rows[1].category_scores).toBeNull();
  });

  it("extracts artifact metadata including polystrata gguf sources and rejects unsafe repo paths", () => {
    const meta = parseOfficialCatalogMeta({
      catalog: {
        models: [
          {
            id: "gemma-4-26b-a4b",
            title: "Gemma-4-26B-A4B",
            publisher: "Google",
            artifacts: [
              {
                id: "polystrata-gemma4-ud-q3-k-m",
                quantization: "UD-Q3_K_M",
                publisher: "Google",
                sources: {
                  polystrata: {
                    gguf_sources: {
                      huggingface_repo: "unsloth/gemma-4-26B-A4B-it-GGUF",
                      modelscope_repo: "unsloth/gemma-4-26B-A4B-it-GGUF",
                    },
                  },
                },
              },
              {
                id: "model-bad-source",
                quantization: "Q4_K_M",
                sources: {
                  hf: { repo: "https://evil.example/foo" },
                  modelscope: { repo: "../etc/passwd" },
                },
              },
            ],
          },
        ],
      },
      evidence: {},
    });

    expect(meta["polystrata-gemma4-ud-q3-k-m"]).toEqual({
      title: "Gemma-4-26B-A4B",
      quantization: "UD-Q3_K_M",
      model_publisher: "Google",
      artifact_publisher: "Google",
      sources: [
        {
          platform: "huggingface",
          repo: "unsloth/gemma-4-26B-A4B-it-GGUF",
          url: "https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF",
        },
        {
          platform: "modelscope",
          repo: "unsloth/gemma-4-26B-A4B-it-GGUF",
          url: "https://modelscope.cn/models/unsloth/gemma-4-26B-A4B-it-GGUF",
        },
      ],
    });
    expect(meta["model-bad-source"]?.sources).toEqual([]);
    expect(buildModelHomepageUrl("huggingface", "only-owner")).toBeNull();
    expect(buildModelHomepageUrl("modelscope", "Qwen/Qwen3-8B-GGUF")).toBe(
      "https://modelscope.cn/models/Qwen/Qwen3-8B-GGUF",
    );
  });

  it("formats authors cleanly across same-publisher, third-party quantizer, and Community models", () => {
    expect(resolveArtifactAuthors("Qwen", "Qwen")).toEqual({ primary: "Qwen", secondary: "" });
    expect(resolveArtifactAuthors("Google", "Unsloth")).toEqual({
      primary: "Google",
      secondary: "Unsloth",
    });
    expect(resolveArtifactAuthors("Community", "AtomicChat")).toEqual({
      primary: "AtomicChat",
      secondary: "",
    });
    expect(
      resolveArtifactAuthors("Google", "", [
        {
          platform: "huggingface",
          repo: "mlx-community/gemma-4-31b-it-4bit",
          url: "https://huggingface.co/mlx-community/gemma-4-31b-it-4bit",
        },
      ]),
    ).toEqual({
      primary: "Google",
      secondary: "mlx-community",
    });
  });

  it("matches author, repo, and platform queries without short-substring false positives", () => {
    const hfOnlyMeta = {
      title: "Qwen4-35B-A3B",
      quantization: "Q4_K_M",
      model_publisher: "Qwen",
      artifact_publisher: "ggml-org",
      sources: [
        {
          platform: "huggingface" as const,
          repo: "ggml-org/Qwen4-35B-A3B-GGUF",
          url: "https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF",
        },
      ],
    };

    expect(hasModelPlatform(hfOnlyMeta.sources, "huggingface")).toBe(true);
    expect(hasModelPlatform(hfOnlyMeta.sources, "modelscope")).toBe(false);
    expect(matchesArtifactSearch("ggml-org", "model-qwen4", hfOnlyMeta)).toBe(true);
    expect(matchesArtifactSearch("hf", "model-qwen4", hfOnlyMeta)).toBe(true);
    expect(matchesArtifactSearch("huggingface", "model-qwen4", hfOnlyMeta)).toBe(true);
    expect(matchesArtifactSearch("modelscope", "model-qwen4", hfOnlyMeta)).toBe(false);
    expect(matchesArtifactSearch("魔搭", "model-qwen4", hfOnlyMeta)).toBe(false);
    expect(matchesArtifactSearch("zz", "model-qwen4", hfOnlyMeta)).toBe(false);
  });

  it("provides valid local SVG logos for both Hugging Face and ModelScope links", () => {
    for (const [platform, src] of Object.entries(PLATFORM_LOGO_SRC)) {
      expect(src, `${platform} logo path`).toMatch(/^\/images\/.+\.svg$/);
      const svg = readFileSync(path.join(process.cwd(), "public", src.slice(1)), "utf8");
      expect(svg).toContain("<svg");
      expect(svg).toMatch(/\bviewBox=/i);
      expect(svg).not.toMatch(/<script\b/i);
      expect(svg).not.toMatch(/<image[^>]+https?:\/\//i);
    }
  });
});

describe("official catalog meta sha256 & browser live refresh", () => {
  it("resolves catalog-meta.json URL from bundle URL, explicit override, or disabled values", () => {
    expect(resolveCatalogMetaUrl("https://updates.evolocal.ai/catalog/v1/catalog.bundle.json", "")).toBe(
      DEFAULT_CATALOG_META_URL,
    );
    expect(resolveCatalogMetaUrl("https://cdn.example.com/v2/catalog.bundle.json", "")).toBe(
      "https://cdn.example.com/v2/catalog-meta.json",
    );
    expect(
      resolveCatalogMetaUrl(
        "https://cdn.example.com/v2/catalog.bundle.json",
        "https://alt.example.com/meta.json",
      ),
    ).toBe("https://alt.example.com/meta.json");
    expect(resolveCatalogMetaUrl("off", "")).toBeNull();
    expect(
      resolveCatalogMetaUrl("https://updates.evolocal.ai/catalog/v1/catalog.bundle.json", "disabled"),
    ).toBeNull();
  });

  it("extracts valid 64-hex sha256 from catalog-meta.json and returns null on malformed or failed responses", async () => {
    const validSha = "A".repeat(64);
    const okFetch = vi.fn(async () => new Response(JSON.stringify({ sha256: validSha }), { status: 200 }));
    await expect(
      fetchOfficialCatalogSha256({
        metaUrl: DEFAULT_CATALOG_META_URL,
        fetchImpl: okFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe("a".repeat(64));

    const badShaFetch = vi.fn(
      async () => new Response(JSON.stringify({ sha256: "not-a-sha" }), { status: 200 }),
    );
    await expect(
      fetchOfficialCatalogSha256({
        metaUrl: DEFAULT_CATALOG_META_URL,
        fetchImpl: badShaFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();

    const failFetch = vi.fn(async () => new Response("err", { status: 503 }));
    await expect(
      fetchOfficialCatalogSha256({
        metaUrl: DEFAULT_CATALOG_META_URL,
        fetchImpl: failFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();
  });

  it("changes public content fingerprint when officialCatalogSha256 changes", () => {
    const base = { tools: [], posts: [], feedItems: [] };
    const hashA = hashPublicContentPayload({ ...base, officialCatalogSha256: "a".repeat(64) });
    const hashB = hashPublicContentPayload({ ...base, officialCatalogSha256: "b".repeat(64) });
    const hashNull = hashPublicContentPayload({ ...base, officialCatalogSha256: null });
    expect(hashA).not.toBe(hashB);
    expect(hashA).not.toBe(hashNull);
  });

  it("fetches R2 bundle as a CORS simple request and degrades gracefully on error or empty payload", async () => {
    const bundle = {
      catalog: {
        models: [
          {
            id: "qwen4",
            title: "Qwen4-35B-A3B",
            publisher: "Qwen",
            artifacts: [
              {
                id: "model-qwen4-test",
                quantization: "Q4_K_M",
                publisher: "Unsloth",
                sources: {
                  hf: { repo: "unsloth/Qwen4-35B-A3B-GGUF" },
                  modelscope: { repo: "unsloth/Qwen4-35B-A3B-GGUF" },
                },
              },
            ],
          },
        ],
      },
      evidence: {
        "model-qwen4-test": [
          { suite: "zh-svg-pelican", speed_tps: 30 },
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-core",
            reasoning_mode: "on",
            passed: 120,
            total: 120,
            speed_tps: 54.9,
            hardware_label: "Apple M5 Pro 64GB",
            measured_at: "2026-12-10T10:13:31Z",
          },
        ],
      },
    };
    const okFetch = vi.fn(async (_: string, init?: RequestInit) => {
      expect(init?.mode).toBe("cors");
      expect(init?.credentials).toBe("omit");
      expect(init?.headers).toBeUndefined();
      return new Response(JSON.stringify(bundle), { status: 200 });
    });

    const fresh = await fetchOfficialCatalogBrowser({
      bundleUrl: "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json",
      fetchImpl: okFetch as unknown as typeof fetch,
    });
    expect(fresh?.benchmarks).toHaveLength(1);
    expect(fresh?.benchmarks[0]?.passed).toBe(120);
    expect(fresh?.benchmarks[0]?.sources).toHaveLength(2);
    expect(fresh?.artifactMeta["model-qwen4-test"]?.title).toBe("Qwen4-35B-A3B");

    const corsErrorFetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      fetchOfficialCatalogBrowser({
        bundleUrl: "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json",
        fetchImpl: corsErrorFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();

    const emptyFetch = vi.fn(
      async () => new Response(JSON.stringify({ catalog: { models: [] }, evidence: {} }), { status: 200 }),
    );
    await expect(
      fetchOfficialCatalogBrowser({
        bundleUrl: "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json",
        fetchImpl: emptyFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();

    const metaOnlyFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            catalog: {
              models: [
                {
                  title: "Qwen3 8B",
                  publisher: "Qwen",
                  artifacts: [{ id: "qwen3-8b-q4", quantization: "Q4_K_M", sources: {} }],
                },
              ],
            },
          }),
          { status: 200 },
        ),
    );
    await expect(
      fetchOfficialCatalogBrowser({
        bundleUrl: "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json",
        fetchImpl: metaOnlyFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();
  });

  it("rejects phantom empty evidence rows and sanitizes out-of-range metrics", async () => {
    const corruptBundle = {
      catalog: { models: [] },
      evidence: {
        "corrupted-artifact": [{}, { engine: "unknown" }, { random: 123 }],
      },
    };
    expect(parseOfficialCatalogBundle(corruptBundle)).toEqual([]);
    await expect(
      fetchOfficialCatalogData({
        bundleUrl: "https://example.test/catalog.bundle.json",
        strict: true,
        fetchImpl: (async () =>
          new Response(JSON.stringify(corruptBundle), { status: 200 })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/returned 0 benchmarks/);

    const baseAgent = {
      agent_id: "dima", agent_version: "1.0.0", protocol_mode: "native_chat", scenario_id: "s1",
      context_tier: 131072, actual_context_min_tokens: 1000, actual_context_median_tokens: 2000,
      actual_context_max_tokens: 3000, sweet_spot_reached: true, cold_prefill_tps: 100, cold_ttft_s: 1.5,
      prefill_source: "engine", warm_ttft_p50_ms: 100, warm_ttft_p95_ms: 200, incremental_prefill_tps: 500,
      cache_hit_rate: 0.9, agent_prefix_stability: 0.95, decode_tps_median: 40, decode_curve: [],
      primary_turns: 5, total_tool_calls: 10, valid_tool_call_rate: 1, protocol_errors: 0,
      compaction_count: 0, completion_status: "completed", wall_time_s: 20, model_time_s: 15, agent_overhead_s: 5,
    };
    const rows = parseOfficialCatalogBundle({
      catalog: { models: [] },
      evidence: {
        "bad-metrics": [
          { engine: "llama-cpp", backends: ["metal"], suite: "zh-core", bundle_version: "3.1.0", speed_metric: "decode_tps", speed_tps: -50, pass_rate: 95, passed: 200, total: 100, context_size: 0, hardware_label: "Apple M4" },
          { engine: "llama-cpp", backends: ["metal"], suite: "agent-interaction", bundle_version: "2.0.0", speed_metric: "decode_tps", speed_tps: -50, pass_rate: 10 / 12, passed: 10, total: 12, context_size: 0, hardware_label: "Apple M4", agent_id: "dima", agent_metrics: { ...baseAgent, completion_status: "task_failed" } },
          { engine: "llama-cpp", backends: ["metal"], suite: "agent-interaction", bundle_version: "2.0.0", speed_metric: "decode_tps", speed_tps: 40, pass_rate: 95, passed: 200, total: 100, hardware_label: "Apple M4", agent_id: "dima", agent_metrics: baseAgent },
          { engine: "llama-cpp", backends: ["metal"], suite: "agent-interaction", bundle_version: "2.0.0", speed_metric: "decode_tps", speed_tps: 40, pass_rate: 11 / 12, passed: 11, total: 12, hardware_label: "Apple M4", agent_id: "dima", agent_metrics: { ...baseAgent, completion_status: "timeout" } },
          { engine: "llama-cpp", backends: ["metal"], suite: "agent-interaction", bundle_version: "2.0.0", speed_metric: "decode_tps", speed_tps: 40, pass_rate: 0, passed: 0, total: 12, hardware_label: "Apple M4", agent_id: "dima", agent_metrics: { ...baseAgent, completion_status: "task_failed" } },
        ],
      },
    });
    expect(rows).toHaveLength(2);
    const agentRow = rows.find((r) => r.suite === "agent-interaction");
    const coreRow = rows.find((r) => r.suite === "zh-core");
    expect(agentRow).toMatchObject({ context_size: 131072, speed_tps: null, decode_tps: null, passed: 10, total: 12 });
    expect(coreRow).toMatchObject({ speed_tps: null, decode_tps: null, pass_rate: null, passed: null, total: null, context_size: null });
  });
});
