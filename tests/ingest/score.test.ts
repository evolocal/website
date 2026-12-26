import { describe, expect, it } from "vitest";

import { scoreEntry } from "@/modules/ingest/score";
import type { SourceRow } from "@/modules/ingest/types";

const makeSource = (overrides: Partial<SourceRow> = {}): SourceRow => ({
  id: 1,
  name: "测试来源",
  type: "rss",
  url: "https://example.com/rss",
  query: null,
  homeUrl: null,
  trust: "editorial",
  autoApprove: false,
  enabled: true,
  minScore: null,
  note: null,
  lastFetchedAt: null,
  lastStatus: null,
  lastError: null,
  lastItemCount: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

describe("scoreEntry", () => {
  it("以 ~ 开头的词要求整词匹配，不会被别的单词包含", () => {
    expect(scoreEntry({ title: "Improving storage and drag-and-drop", excerpt: "" }, makeSource()).relevant).toBe(
      false,
    );
    expect(scoreEntry({ title: "An exploratory look at our roadmap", excerpt: "" }, makeSource()).relevant).toBe(
      false,
    );
    const ragHit = scoreEntry({ title: "Retrieval with a RAG pipeline", excerpt: "" }, makeSource());
    expect(ragHit.relevant).toBe(true);
    expect(ragHit.matchedTerms).toContain("~rag");
  });

  it("官方版本发布的标题只有版本号时仍然相关", () => {
    const source = makeSource({ type: "github_releases", trust: "official" });
    const result = scoreEntry({ title: "ollama v0.12.3", excerpt: "Bug fixes." }, source);
    expect(result.relevant).toBe(true);
    const editorial = makeSource({ type: "rss", trust: "editorial" });
    expect(scoreEntry({ title: "v0.12.3", excerpt: "Bug fixes." }, editorial).relevant).toBe(false);
  });

  it("非发布类官方来源未命中词典时仍判为不相关", () => {
    const source = makeSource({ type: "rss", trust: "official", autoApprove: true });
    const result = scoreEntry({ title: "Depth Pro 2: metric monocular depth", excerpt: "" }, source);
    expect(result.relevant).toBe(false);
    expect(result.score).toBe(0);
  });

  it("官方版本发布记录命中的关键词并按规则累加得分", () => {
    const source = makeSource({
      type: "github_releases",
      trust: "official",
    });
    const result = scoreEntry({ title: "v1.9.6", excerpt: "ggml, CUDA and FP8 kernels." }, source);
    expect(result.relevant).toBe(true);
    expect(result.matchedTerms).toEqual(expect.arrayContaining(["ggml", "cuda", "~fp8"]));
    expect(result.score).toBe(8);
  });

  it("LoRA 与量化关键词都能计入相关性并按权重打分", () => {
    const loraHit = scoreEntry({ title: "BQ-LoRA: low-rank adapters", excerpt: "" }, makeSource());
    expect(loraHit.relevant).toBe(true);
    expect(loraHit.matchedTerms).toContain("~lora");

    const quantHit = scoreEntry({ title: "Quantizing Diffusion LLMs", excerpt: "" }, makeSource());
    expect(quantHit.relevant).toBe(true);
    expect(quantHit.matchedTerms).toContain("quantiz");
  });

  it("避免 Llamasoft、Datasette sandbox 与泛 embedding 误命中，同时保留真实型号", () => {
    expect(scoreEntry({ title: "Porting Old Llamasoft Games to iOS", excerpt: "" }, makeSource()).relevant).toBe(false);
    expect(scoreEntry({ title: "Homomorphically Encrypted Llama3-8B", excerpt: "" }, makeSource()).relevant).toBe(true);
    expect(scoreEntry({ title: "Running Llama 3.1 locally", excerpt: "" }, makeSource()).relevant).toBe(true);
    expect(
      scoreEntry({ title: "Datasette Apps running in a sandbox against SQLite", excerpt: "" }, makeSource()).relevant,
    ).toBe(false);
    expect(
      scoreEntry({ title: "What Sentence Embeddings Know About Propositional Decomposition", excerpt: "" }, makeSource())
        .relevant,
    ).toBe(false);
    const ragBenchmark = scoreEntry({ title: "Local embedding model benchmark for RAG", excerpt: "" }, makeSource());
    expect(ragBenchmark.relevant).toBe(true);
    expect(ragBenchmark.matchedTerms).toEqual(expect.arrayContaining(["embedding model", "~rag"]));
  });

  it("extraPoints 为 NaN、Infinity 或负数时不污染总分也不产生负分", () => {
    const source = makeSource({ type: "hn_query", trust: "community", minScore: 10 });
    const baseline = scoreEntry({ title: "llama.cpp benchmark", excerpt: "" }, source);
    expect(baseline.relevant).toBe(true);
    expect(baseline.score).toBeGreaterThan(0);

    for (const badExtra of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -500, -1]) {
      const scored = scoreEntry({ title: "llama.cpp benchmark", excerpt: "", extraPoints: badExtra }, source);
      expect(Number.isFinite(scored.score)).toBe(true);
      expect(scored.score).toBe(baseline.score);
      expect(scored.score).toBeGreaterThanOrEqual(0);
    }

    const boosted = scoreEntry({ title: "llama.cpp benchmark", excerpt: "", extraPoints: 75 }, source);
    expect(boosted.score).toBe(baseline.score + 3);
  });
});
