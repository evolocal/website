import { describe, expect, it } from "vitest";

import { decodeHtmlEntities, extractHtmlPageExcerpt, htmlToText } from "@/modules/ingest/html";
import { htmlToText as normalizeHtmlToText, titleKeyFor } from "@/modules/ingest/normalize";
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
});
