import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

const { mockClientInstances, MockClient } = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;
  const instances: FakePgClient[] = [];

  class FakePgClient {
    options: Record<string, unknown>;
    private listeners = new Map<string, Listener[]>();
    connect = vi.fn(async () => undefined);
    query = vi.fn(async (sqlText: string) => {
      if (sqlText.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sqlText.includes("pg_advisory_unlock")) return { rows: [{ unlocked: true }] };
      return { rows: [] };
    });
    end = vi.fn(async () => { this.emit("end"); });
    on = vi.fn((event: string, listener: Listener) => {
      const list = this.listeners.get(event) ?? [];
      list.push(listener);
      this.listeners.set(event, list);
      return this;
    });
    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener(...args);
    }
    constructor(options: Record<string, unknown>) {
      this.options = options;
      instances.push(this);
    }
  }

  return { mockClientInstances: instances, MockClient: FakePgClient };
});

vi.mock("pg", () => ({ Client: MockClient }));

import { discoverFeedUrl, parseFeed } from "@/modules/ingest/adapters/feed";
import { decodeHtmlEntities, htmlToText } from "@/modules/ingest/html";
import * as ingestHttp from "@/modules/ingest/http";
import * as ingestLock from "@/modules/ingest/lock";
import { canonicalizeUrl as canonicalizeUrlWeb, truncate } from "@/modules/ingest/normalize";
import { scoreEntry } from "@/modules/ingest/score";
import { callLlmTriage, runTriage } from "@/modules/ingest/triage";
import { readLlmTriageConfig, type LlmTriageConfig } from "@/modules/ingest/triage-schema";
import type { SourceRow } from "@/modules/ingest/types";
import { canonicalizeUrl as canonicalizeUrlEdge } from "../../supabase/functions/admin-api/helpers";

const SAMPLE_SOURCE: SourceRow = {
  id: 1, name: "HN Local AI", type: "hn_query", url: null, query: "llama.cpp", homeUrl: null,
  trust: "community", autoApprove: false, enabled: true, minScore: 0, note: null,
  lastFetchedAt: null, lastStatus: null, lastError: null, lastItemCount: null,
  createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: new Date("2026-12-01T00:00:00Z"),
};

const BASE_TRIAGE_CONFIG: LlmTriageConfig = {
  apiKey: "sk-test-1234567890abcdef",
  baseUrl: "https://llm.example/v1",
  model: "gpt-4o-mini",
  mode: "auto",
  maxItems: 10,
  maxAutoApprove: 5,
};

function silenceConsole() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { i += 1; continue; }
      return true;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function createEmptyTriageDb() {
  const chain = { from: () => chain, innerJoin: () => chain, where: () => chain, orderBy: () => chain, limit: async () => [] };
  return { select: () => chain };
}

afterEach(() => {
  mockClientInstances.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("WEB-90-02: ingest_lock_rejects_transaction_pooler_port_6543", () => {
  it("rejects port 6543 in URL and malformed fallback connection strings and accepts other ports", async () => {
    const arbHost = fc.stringMatching(/^[a-z0-9][a-z0-9.-]{1,18}[a-z0-9]$/);
    const arbPort6543Conn = fc.oneof(
      arbHost.map((h) => `postgres://postgres.proj:secret@${h}:6543/postgres?sslmode=require`),
      arbHost.map((h) => `postgresql://user:pass@${h}:6543/db`),
      arbHost.map((h) => `postgres://user:pass@bad ${h}:6543/postgres`),
      arbHost.map((h) => `${h}_pooler:6543/postgres`),
    );

    await fc.assert(
      fc.asyncProperty(arbPort6543Conn, async (conn) => {
        mockClientInstances.length = 0;
        await expect(ingestLock.withIngestLock(async () => "ok", conn)).rejects.toThrow(/6543|5432/);
        expect(mockClientInstances).toHaveLength(0);
        expect(() => ingestLock.assertSessionPoolerConnectionString(conn)).toThrow(/6543/);
      }),
      { numRuns: 30 },
    );

    const arbSafePort = fc.integer({ min: 1, max: 65535 }).filter((p) => p !== 6543);
    await fc.assert(
      fc.property(arbHost, fc.option(arbSafePort, { nil: null }), (h, port) => {
        const conn = port === null ? `postgres://user:pass@${h}/postgres` : `postgres://user:pass@${h}:${port}/postgres`;
        expect(() => ingestLock.assertSessionPoolerConnectionString(conn)).not.toThrow();
      }),
      { numRuns: 60 },
    );
  });
});

describe("WEB-92-02: ingest_lock_abort_signal_and_unlock_guard", () => {
  it("aborts work(signal) and rejects withIngestLock on pg client error/end or unlock returning false", async () => {
    silenceConsole();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("error" as const, "end" as const), fc.stringMatching(/^[a-zA-Z0-9_ ]{3,20}$/), async (eventKind, errMsg) => {
        mockClientInstances.length = 0;
        let capturedSignal: AbortSignal | undefined;
        await expect(
          ingestLock.withIngestLock(async (signal) => {
            capturedSignal = signal;
            const client = mockClientInstances[0]!;
            queueMicrotask(() => {
              if (eventKind === "error") client.emit("error", new Error(errMsg));
              else client.emit("end");
            });
            await new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, 25);
              signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); });
            });
            return "finished";
          }, "postgres://user:pass@pooler.example:5432/postgres"),
        ).rejects.toThrow(/lock lost|ended unexpectedly/i);
        expect(capturedSignal?.aborted).toBe(true);
        expect(await ingestLock.withIngestLock(async () => "recovered", "postgres://user:pass@pooler.example:5432/postgres")).toEqual({
          acquired: true,
          value: "recovered",
        });
      }),
      { numRuns: 12 },
    );

    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 16 }), async (payload) => {
        mockClientInstances.length = 0;
        let capturedSignal: AbortSignal | undefined;
        await expect(
          ingestLock.withIngestLock(async (signal) => {
            capturedSignal = signal;
            mockClientInstances[0]!.query.mockImplementationOnce(async () => ({ rows: [{ unlocked: false }] }));
            return payload;
          }, "postgres://user:pass@pooler.example:5432/postgres"),
        ).rejects.toThrow(/no longer held/i);
        expect(capturedSignal?.aborted).toBe(true);
        expect(await ingestLock.withIngestLock(async () => "ok", "postgres://user:pass@pooler.example:5432/postgres")).toEqual({
          acquired: true,
          value: "ok",
        });
      }),
      { numRuns: 12 },
    );
  });

  it("enforces assertNotAborted and combineAbortSignal propagation", async () => {
    await fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 30 }), (reason) => {
        const ctrl = new AbortController();
        expect(() => ingestHttp.assertNotAborted(ctrl.signal)).not.toThrow();
        const combined = ingestHttp.combineAbortSignal(10_000, ctrl.signal);
        expect(combined.aborted).toBe(false);
        ctrl.abort(new Error(reason));
        expect(combined.aborted).toBe(true);
        expect(() => ingestHttp.assertNotAborted(ctrl.signal)).toThrow(reason);
      }),
      { numRuns: 40 },
    );
  });
});

describe("WEB-92-03: llm_triage_config_fail_closed_validation", () => {
  it("throws on invalid LLM_BASE_URL, LLM_TRIAGE_MODE, and integer limits while allowing 0 and clamping valid ints", async () => {
    const arbBadUrl = fc.oneof(
      fc.constantFrom("ftp://llm.example/v1", "file:///etc/passwd", "javascript:alert(1)", "not-a-url", "://broken", "https://"),
      fc.stringMatching(/^[a-z]{3,8}:\/\/$/),
    );
    await fc.assert(
      fc.property(arbBadUrl, (baseUrl) => {
        expect(() => readLlmTriageConfig({ LLM_API_KEY: "sk-key", LLM_BASE_URL: baseUrl })).toThrow(/LLM_BASE_URL/);
      }),
      { numRuns: 40 },
    );

    const arbBadMode = fc.stringMatching(/^[A-Za-z0-9_-]{1,16}$/).filter((m) => !["auto", "strict", "draft"].includes(m.toLowerCase()));
    await fc.assert(
      fc.property(arbBadMode, (mode) => {
        expect(() => readLlmTriageConfig({ LLM_API_KEY: "sk-key", LLM_TRIAGE_MODE: mode })).toThrow(/LLM_TRIAGE_MODE/);
      }),
      { numRuns: 50 },
    );

    const arbBadLimit = fc.oneof(fc.integer({ min: -100, max: 0 }).map(String), fc.constantFrom("1.5", "1e2", "0x10", "abc", "10px", "+5"));
    await fc.assert(
      fc.property(arbBadLimit, (badLimit) => {
        expect(() => readLlmTriageConfig({ LLM_API_KEY: "sk-key", LLM_TRIAGE_LIMIT: badLimit })).toThrow(/LLM_TRIAGE_LIMIT/);
      }),
      { numRuns: 40 },
    );

    const arbBadApprove = fc.oneof(fc.integer({ min: -100, max: -1 }).map(String), fc.constantFrom("1.5", "1e1", "abc", "-0", "+2"));
    await fc.assert(
      fc.property(arbBadApprove, (badApprove) => {
        expect(() => readLlmTriageConfig({ LLM_API_KEY: "sk-key", LLM_TRIAGE_MAX_APPROVE: badApprove })).toThrow(/LLM_TRIAGE_MAX_APPROVE/);
      }),
      { numRuns: 40 },
    );

    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 200 }), fc.integer({ min: 0, max: 200 }), fc.constantFrom("auto", "strict", "draft", "AUTO", "Strict"), (limit, maxApprove, mode) => {
        const cfg = readLlmTriageConfig({
          LLM_API_KEY: "sk-valid",
          LLM_BASE_URL: "https://llm.example/v1///",
          LLM_TRIAGE_MODE: mode,
          LLM_TRIAGE_LIMIT: String(limit),
          LLM_TRIAGE_MAX_APPROVE: String(maxApprove),
        });
        expect(cfg?.baseUrl).toBe("https://llm.example/v1");
        expect(cfg?.maxItems).toBe(Math.min(limit, 60));
        expect(cfg?.maxAutoApprove).toBe(Math.min(maxApprove, 30));
      }),
      { numRuns: 60 },
    );

    expect(readLlmTriageConfig({ LLM_API_KEY: "sk-valid", LLM_TRIAGE_MAX_APPROVE: "0" })?.maxAutoApprove).toBe(0);
    expect(readLlmTriageConfig({ LLM_API_KEY: "   " })).toBeNull();
  });
});

describe("WEB-92-19: triage_concurrency_nul_strip_and_secret_redaction", () => {
  it("throws RangeError on invalid runTriage concurrency, strips NUL bytes in callLlmTriage, and redacts HTTP error secrets", async () => {
    const arbBadConc = fc.oneof(fc.integer({ min: -50, max: 0 }), fc.constantFrom(0.5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY));
    await fc.assert(
      fc.asyncProperty(arbBadConc, async (concurrency) => {
        await expect(runTriage(createEmptyTriageDb() as never, { config: BASE_TRIAGE_CONFIG, concurrency })).rejects.toThrow(RangeError);
      }),
      { numRuns: 20 },
    );

    const candidate = {
      id: 1, title: "llama.cpp b5500", excerpt: "Faster quantized inference on local GPUs",
      url: "https://github.com/ggml-org/llama.cpp/releases/tag/b5500",
      sourceName: "llama.cpp", sourceTrust: "official" as const, itemType: "release" as const, score: 9,
    };
    const arbText = fc.stringMatching(/^[A-Za-z0-9 ]{2,20}$/).filter((s) => s.trim().length > 0);
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("approve" as const, "maybe" as const, "reject" as const), arbText, arbText, arbText, async (verdict, a, b, c) => {
        const payload = { verdict, reason: `\u0000${a}\u0000`, titleZh: `${b.slice(0, 1)}\u0000${b.slice(1)}`, summaryZh: `${c}\u0000\u0000` };
        const fetchImpl: typeof fetch = async () => Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] }, { status: 200 });
        const res = await callLlmTriage(candidate, [], BASE_TRIAGE_CONFIG, fetchImpl);
        expect(res.reason).toBe(a.trim());
        expect(res.titleZh).toBe(b.trim());
        expect(res.summaryZh).toBe(c.trim());
        expect(`${res.reason}${res.titleZh}${res.summaryZh}`).not.toContain("\u0000");
      }),
      { numRuns: 25 },
    );

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 400, max: 599 }), fc.stringMatching(/^[A-Za-z0-9_-]{18,28}$/), async (status, tail) => {
        const secret = `sk-${tail}`;
        const fetchImpl: typeof fetch = async () => new Response(`rejected ${secret} Bearer tok_${tail}`, { status });
        let caught: Error | null = null;
        try { await callLlmTriage(candidate, [], BASE_TRIAGE_CONFIG, fetchImpl); } catch (err) { caught = err as Error; }
        expect(caught).toBeInstanceOf(Error);
        expect(caught?.message).not.toContain(secret);
        expect(caught?.message).toContain("[REDACTED]");
      }),
      { numRuns: 20 },
    );
  });
});

describe("WEB-91-01: html_entity_codepoints_and_rss_unprefixed_precedence", () => {
  it("decodes exact HTML5 codepoints/Win-1252 without lone surrogates and prefers unprefixed RSS title/link", async () => {
    const exactCases: ReadonlyArray<[string, string]> = [
      ["&cdot;", "\u010b"], ["&rsquor;", "\u2019"], ["&rdquor;", "\u201d"],
      ["&centerdot;", "\u00b7"], ["&CenterDot;", "\u00b7"],
      ["&#128;", "\u20ac"], ["&#x93;", "\u201c"], ["&#x94;", "\u201d"], ["&#151;", "\u2014"],
      ["&#0;", "\uFFFD"], ["&#xD800;", "\uFFFD"], ["&#xDFFF;", "\uFFFD"], ["&#x110000;", "\uFFFD"],
    ];
    await fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9 ]{0,10}$/), fc.constantFrom(...exactCases), fc.stringMatching(/^[A-Za-z0-9 ]{0,10}$/), (pre, [ent, exp], suf) => {
        expect(decodeHtmlEntities(`${pre}${ent}${suf}`)).toBe(`${pre}${exp}${suf}`);
      }),
      { numRuns: 80 },
    );

    const arbChunk = fc.oneof(
      fc.integer({ min: 0, max: 0x120000 }).map((n) => `&#${n};`),
      fc.integer({ min: 0, max: 0x120000 }).map((n) => `&#x${n.toString(16)};`),
      fc.constantFrom("&cdot;", "&rsquor;", "&rdquor;", "&amp;", "&unknown;"),
      fc.stringMatching(/^[A-Za-z0-9 ]{1,6}$/),
    );
    await fc.assert(
      fc.property(fc.array(arbChunk, { maxLength: 10 }).map((a) => a.join("")), (text) => {
        expect(hasLoneSurrogate(decodeHtmlEntities(text))).toBe(false);
      }),
      { numRuns: 100 },
    );

    const arbWord = fc.stringMatching(/^[A-Za-z0-9]{3,14}$/);
    await fc.assert(
      fc.property(arbWord, arbWord, arbWord, arbWord, (mediaTitle, realTitle, atomSlug, realSlug) => {
        fc.pre(mediaTitle !== realTitle && atomSlug !== realSlug);
        const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel><media:title>Ignored</media:title><title>Canonical</title><item><media:title>${mediaTitle}</media:title><title>${realTitle}</title><atom:link>https://example.com/atom/${atomSlug}</atom:link><link>https://example.com/real/${realSlug}</link><description>Summary</description></item></channel></rss>`;
        const parsed = parseFeed(xml);
        expect(parsed?.title).toBe("Canonical");
        expect(parsed?.entries[0]?.title).toBe(realTitle);
        expect(parsed?.entries[0]?.url).toBe(`https://example.com/real/${realSlug}`);
      }),
      { numRuns: 60 },
    );
  });
});

describe("WEB-92-18: ingest_url_truncate_score_html_feed_and_charset", () => {
  it("preserves Web/Edge canonicalizeUrl parity, surrogate-safe truncate, non-negative scoreEntry extraPoints, and htmlToText resilience", async () => {
    const arbUtm = fc.constantFrom("UTM_SOURCE", "Utm_Medium", "UTM_CAMPAIGN", "FBCLID", "SI");
    const arbSlug = fc.stringMatching(/^[a-z0-9_-]{3,12}$/);
    const arbUrl = fc.oneof(
      fc.tuple(arbSlug, arbUtm, arbSlug).map(([p, k, v]) => `http://m.youtube.com/@${p}?${k}=${v}&tab=videos`),
      fc.tuple(arbSlug, arbUtm, arbSlug).map(([id, k, v]) => `http://m.youtube.com/watch?v=${id}&${k}=${v}`),
      fc.tuple(arbSlug, arbUtm, arbSlug).map(([p, k, v]) => `https://example.com/${p}?${k}=${v}&keep=1`),
    );
    await fc.assert(
      fc.property(arbUrl, (url) => {
        const web = canonicalizeUrlWeb(url);
        expect(web).toBe(canonicalizeUrlEdge(url));
        const parsed = new URL(web);
        for (const key of parsed.searchParams.keys()) {
          expect(key.toLowerCase().startsWith("utm_")).toBe(false);
          expect(["fbclid", "si"]).not.toContain(key.toLowerCase());
        }
        if (url.includes("m.youtube.com")) expect(parsed.protocol).toBe("https:");
      }),
      { numRuns: 90 },
    );

    const arbAstral = fc.array(fc.constantFrom("🚀", "😀", "𠀀", "a", "测", "。"), { minLength: 4, maxLength: 30 }).map((a) => a.join(""));
    await fc.assert(
      fc.property(arbAstral, fc.integer({ min: 1, max: 25 }), (text, max) => {
        expect(hasLoneSurrogate(truncate(text, max))).toBe(false);
      }),
      { numRuns: 100 },
    );

    const baseline = scoreEntry({ title: "llama.cpp release", excerpt: "GGUF quantization", extraPoints: 0 }, SAMPLE_SOURCE);
    expect(baseline.relevant).toBe(true);
    await fc.assert(
      fc.property(fc.oneof(fc.integer({ min: -10_000, max: -1 }), fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY)), (extraPoints) => {
        const scored = scoreEntry({ title: "llama.cpp release", excerpt: "GGUF quantization", extraPoints }, SAMPLE_SOURCE);
        expect(scored.score).toBe(baseline.score);
        expect(Number.isFinite(scored.score)).toBe(true);
      }),
      { numRuns: 50 },
    );

    await fc.assert(
      fc.property(fc.constantFrom("model", "quant", "prompt", "tensor"), fc.stringMatching(/^[A-Za-z0-9]{4,14}$/), (tok, tail) => {
        const out = htmlToText(`<p>Use <${tok}> at <https://example.com/${tail}></p>`);
        expect(out).toContain(`<${tok}>`);
        expect(out).toContain(`<https://example.com/${tail}>`);
        expect(htmlToText(`Lead <script> ${tail}`)).toContain(tail);
      }),
      { numRuns: 60 },
    );
  });

  it("resolves parseFeed relative/xml:base URLs, enforces discoverFeedUrl scheme/charset, and decodes BOM/header/xml charsets", async () => {
    const arbSlug = fc.stringMatching(/^[a-z0-9-]{3,12}$/);
    await fc.assert(
      fc.property(arbSlug, arbSlug, (dir, slug) => {
        const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><item><title>A</title><link>/posts/${slug}</link></item></channel></rss>`;
        expect(parseFeed(rss, "https://blog.example/feed/rss.xml")?.entries[0]?.url).toBe(`https://blog.example/posts/${slug}`);

        const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://blog.example/${dir}/"><title>T</title><entry><id>1</id><title>A</title><link href="${slug}.html"/></entry></feed>`;
        expect(parseFeed(atom)?.entries[0]?.url).toBe(`https://blog.example/${dir}/${slug}.html`);

        const goodHtml = `<link rel="alternate" type="application/rss+xml; charset=utf-8" href="/${dir}/${slug}.xml">`;
        expect(discoverFeedUrl(goodHtml, "https://blog.example/page")).toBe(`https://blog.example/${dir}/${slug}.xml`);

        const badHtml = `<link rel="alternate" type="application/rss+xml" href="javascript:${slug}">`;
        expect(discoverFeedUrl(badHtml, "https://blog.example/page")).toBeNull();
      }),
      { numRuns: 60 },
    );

    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9]{2,10}$/), async (word) => {
        const leBytes = new Uint8Array(2 + word.length * 2);
        leBytes[0] = 0xff;
        leBytes[1] = 0xfe;
        for (let i = 0; i < word.length; i += 1) { leBytes[2 + i * 2] = word.charCodeAt(i); leBytes[3 + i * 2] = 0; }
        expect(await ingestHttp.decodeResponseText(new Response(leBytes, { status: 200 }))).toBe(word);

        const latinBytes = new Uint8Array([...Array.from(word, (ch) => ch.charCodeAt(0)), 0x20, 0x63, 0x61, 0x66, 0xe9]);
        vi.stubGlobal("fetch", async () => new Response(latinBytes, { status: 200, headers: { "content-type": "text/plain; charset=windows-1252" } }));
        expect(await ingestHttp.fetchText("https://example.com/latin")).toBe(`${word} café`);

        const xmlPre = `<?xml version="1.0" encoding="iso-8859-1"?><t>${word} caf`;
        const xmlSuf = "</t>";
        const xmlBytes = new Uint8Array([...Array.from(xmlPre, (ch) => ch.charCodeAt(0)), 0xe9, ...Array.from(xmlSuf, (ch) => ch.charCodeAt(0))]);
        expect(await ingestHttp.decodeResponseText(new Response(xmlBytes, { status: 200 }))).toBe(`${xmlPre}é${xmlSuf}`);
      }),
      { numRuns: 20 },
    );
  });
});
