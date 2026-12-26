import { describe, expect, it } from "vitest";

import { decodeHtmlEntities, extractHtmlPageExcerpt, htmlToText } from "@/modules/ingest/html";
import { htmlToText as normalizeHtmlToText, titleKeyFor } from "@/modules/ingest/normalize";
import { scoreEntry } from "@/modules/ingest/score";
import { fetchSupplementExcerpt } from "@/modules/ingest/triage-excerpt";

describe("ingest/html decodeHtmlEntities", () => {
  it("decodes named, decimal, hex, and Windows-1252 C1 entities in a single pass", () => {
    expect(decodeHtmlEntities("A &amp; B &lt; C &gt; D &quot;E&quot; &apos;F&apos;")).toBe('A & B < C > D "E" \'F\'');
    expect(decodeHtmlEntities("&mdash;&ndash;&lsquo;a&rsquo;&ldquo;b&rdquo;&hellip;&copy;&euro;&rarr;&alpha;")).toBe(
      "—–‘a’“b”…©€→α",
    );
    expect(decodeHtmlEntities("&#39; &#65; &#x42; &#X1F680;")).toBe("' A B 🚀");
    expect(decodeHtmlEntities("&#128; &#146; &#151; &#x93;&#x94;")).toBe("€ ’ — “”");
    expect(decodeHtmlEntities("&amp;lt; &unknownEntity;")).toBe("&lt; &unknownEntity;");
  });

  it("decodes common HTML5 aliases and keeps title deduplication keys consistent", () => {
    expect(decodeHtmlEntities("vRAM &leq; 16GB &amp; speed &geq; 80 tok/s &check; &neq; 0 &bullet; &pm;1")).toBe(
      "vRAM ≤ 16GB & speed ≥ 80 tok/s ✓ ≠ 0 • ±1",
    );
    const fromAliases = htmlToText("Local LLM &geq; 100 tok/s &leq; 8GB &check;");
    const fromUnicode = htmlToText("Local LLM ≥ 100 tok/s ≤ 8GB ✓");
    expect(fromAliases).toBe(fromUnicode);
    expect(titleKeyFor(fromAliases)).toBe(titleKeyFor(fromUnicode));
  });

  it("handles invalid, surrogate, zero, and out-of-range numeric code points safely", () => {
    expect(decodeHtmlEntities("&#0; &#55296; &#xDFFF; &#x110000; &#99999999999999999999;")).toBe(
      "\uFFFD \uFFFD \uFFFD \uFFFD \uFFFD",
    );
  });
});

describe("ingest/html htmlToText", () => {
  it("re-exports htmlToText from normalize.ts identically", () => {
    expect(normalizeHtmlToText).toBe(htmlToText);
  });

  it("preserves '<' in plain text while decoding HTML entities", () => {
    expect(htmlToText("latency < 10ms &amp; memory < 4GB")).toBe("latency < 10ms & memory < 4GB");
    expect(htmlToText("")).toBe("");
  });

  it("removes script/style/noscript/comments, separates block tags, and handles '>' inside quoted attributes", () => {
    const html = `
      <!-- hidden <p>comment</p> -->
      <STYLE type="text/css">.a > .b { content: "</p>"; }</STYLE>
      <script>const s = "<p>ignored</p>"; if (a < b && c > d) {}</script>
      <noscript>Enable JavaScript</noscript>
      <article>
        <h1>Title &mdash; 1</h1>
        <p>First <a title="1 > 0" href="https://example.com">link</a><br/>line</p>
        <div>Second<span>joined</span></div>
      </article>
    `;
    expect(htmlToText(html)).toBe("Title — 1 First link line Secondjoined");
  });

  it("preserves unclosed raw tags, non-HTML generic brackets, Markdown autolinks, and unclosed attribute quotes", () => {
    expect(htmlToText("Preventing <script> XSS in Open WebUI local chat")).toBe(
      "Preventing <script> XSS in Open WebUI local chat",
    );
    expect(htmlToText("<script> handling fix in Ollama WebUI")).toBe("<script> handling fix in Ollama WebUI");
    expect(htmlToText("Fix `<script>` escaping in chat UI\n\n- Added CUDA 12.8 support")).toBe(
      "Fix `<script>` escaping in chat UI - Added CUDA 12.8 support",
    );
    expect(htmlToText("Why C++ <vector> and std::pair<int, double> matter for llama.cpp")).toBe(
      "Why C++ <vector> and std::pair<int, double> matter for llama.cpp",
    );
    expect(htmlToText("Benchmark repo: <https://github.com/ggml-org/llama.cpp> — 120 tok/s")).toBe(
      "Benchmark repo: <https://github.com/ggml-org/llama.cpp> — 120 tok/s",
    );
    expect(htmlToText("Local API: <http://127.0.0.1:8080/v1>")).toBe("Local API: <http://127.0.0.1:8080/v1>");
    expect(
      htmlToText('<p>Intro <a title="unclosed>middle</p><p>Important second paragraph about llama.cpp</p>'),
    ).toBe("Intro middle Important second paragraph about llama.cpp");
    expect(
      htmlToText('<p>Intro <a title="unclosed>middle</p><p>He said "important" to llama.cpp</p>'),
    ).toBe('Intro middle He said "important" to llama.cpp');

    const title = htmlToText("Preventing <script> XSS in llama.cpp server WebUI");
    const scored = scoreEntry(
      { title, excerpt: "Security advisory" },
      {
        id: 1,
        name: "Sec",
        type: "rss",
        url: "https://example.com/rss",
        query: null,
        homeUrl: null,
        trust: "editorial",
        autoApprove: false,
        enabled: true,
        minScore: 0,
        note: null,
        lastFetchedAt: null,
        lastStatus: null,
        lastError: null,
        lastItemCount: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );
    expect(scored.relevant).toBe(true);
  });

  it("handles pathological unclosed tags in linear time without ReDoS", () => {
    const start = performance.now();
    expect(htmlToText("<a ".repeat(60_000)).length).toBeGreaterThan(0);
    expect(htmlToText("<script ".repeat(20_000) + ">").length).toBeGreaterThan(0);
    expect(htmlToText("<script>".repeat(30_000)).length).toBeGreaterThan(0);
    expect(extractHtmlPageExcerpt("<p ".repeat(60_000)).paragraphs).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe("ingest/html extractHtmlPageExcerpt & triage-excerpt", () => {
  it("handles attribute ordering, single/unquoted attrs, '>' in content, and meta description precedence", () => {
    const html = `
      <html>
        <head>
          <title>Local AI &amp; Quantization</title>
          <meta property='og:description' content='OG fallback description'>
          <meta
            content="Primary &mdash; 4-bit > 8-bit throughput"
            name=description
          />
        </head>
        <body>
          <script><p>This script paragraph is well over fifty characters long and must be ignored completely.</p></script>
          <!-- <p>This commented paragraph is also well over fifty characters long and must be ignored.</p> -->
          <p>Short.</p>
          <main>
            <p>First substantial paragraph explaining <strong>local</strong> GPU inference performance across GGUF quantizations.
            <p>Second substantial paragraph detailing KV-cache memory savings &amp; Apple Silicon unified memory bandwidth.</p>
            <p>Third substantial paragraph that should not be included because only two paragraphs are collected.</p>
          </main>
        </body>
      </html>
    `;

    const excerpt = extractHtmlPageExcerpt(html);
    expect(excerpt.title).toBe("Local AI & Quantization");
    expect(excerpt.metaDescription).toBe("Primary — 4-bit > 8-bit throughput");
    expect(excerpt.paragraphs).toEqual([
      "First substantial paragraph explaining local GPU inference performance across GGUF quantizations.",
      "Second substantial paragraph detailing KV-cache memory savings & Apple Silicon unified memory bandwidth.",
    ]);
  });

  it("falls back to og:description when meta[name=description] is absent or empty", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        `<html><head><title>Article</title><meta name="description" content="  "><meta content="OpenGraph &amp; Summary" property="og:description"></head><body><p>Paragraph text that exceeds fifty characters to verify excerpt extraction works smoothly.</p></body></html>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      );

    const result = await fetchSupplementExcerpt("https://example.com/article", { fetchImpl: mockFetch });
    expect(result).toBe(
      "OpenGraph & Summary Paragraph text that exceeds fifty characters to verify excerpt extraction works smoothly.",
    );
  });

  it("accepts uppercase Content-Type headers and decodes non-UTF-8 HTML responses", async () => {
    const upperFetch: typeof fetch = async () =>
      new Response(
        '<html><head><title>Local LLM Guide</title><meta name="description" content="Complete guide to running llama.cpp locally."></head><body><p>Running quantized GGUF models on unified memory gives high throughput without cloud GPUs.</p></body></html>',
        { status: 200, headers: { "Content-Type": "TEXT/HTML; charset=UTF-8" } },
      );

    const upperResult = await fetchSupplementExcerpt("https://example.com/upper", { fetchImpl: upperFetch });
    expect(upperResult).toContain("Complete guide to running llama.cpp locally.");

    const latin1Html = Buffer.from(
      '<html><head><title>Caf\xe9 AI</title><meta name="description" content="R\xe9sum\xe9 of \xdcber llama.cpp benchmarks."></head><body><p>Detailed local GGUF \xe9valuation across Apple Silicon unified memory bandwidth and throughput.</p></body></html>',
      "latin1",
    );
    const latin1Fetch: typeof fetch = async () =>
      new Response(latin1Html, {
        status: 200,
        headers: { "Content-Type": "TEXT/HTML; charset=iso-8859-1" },
      });

    const latin1Result = await fetchSupplementExcerpt("https://example.com/latin1", { fetchImpl: latin1Fetch });
    expect(latin1Result).toContain("Résumé of Über llama.cpp benchmarks.");
    expect(latin1Result).not.toContain("\uFFFD");
  });
});
