import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { localizePath } from "@/lib/i18n/routing";
import {
  codePointLength, FEEDBACK_ADMIN_REPLY_MAX_LEN, FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_TICKET_SCHEMA_VERSION, FEEDBACK_TITLE_MAX_LEN, feedbackTicketInputSchema,
  resolveMeSignInNextPath, sanitizeMultilineText, sanitizeSingleLineText,
} from "@/modules/community/feedback-contracts";
import { buildSupabaseDbQueryArgs, parseSupabaseMajorVersion } from "../../scripts/lib/feedback-triage-sql.mjs";
import {
  buildGitHubIssueFallbackUrl, formatGitHubIssueMarkdown, handleFeedbackAction,
  parseGitHubIssueUrl, redactPrivateAttachmentUrls, validateFeedbackUpdate,
  type FeedbackDbClient, type FeedbackTicketRow, type HydratedFeedbackTicket,
} from "../../supabase/functions/admin-api/handlers-feedback";
import {
  detectImageFormatAndDimensions, extractOwnedAttachmentPaths, MAX_FEEDBACK_ATTACHMENT_BYTES,
  MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN, MAX_FEEDBACK_ATTACHMENTS, parseStoredAttachments,
  sanitizeAttachmentFilename, validateScreenshotFiles, type ScreenshotFileLike,
} from "../../supabase/functions/inferyard-feedback/attachments";
import { handleFeedbackRequest, type FeedbackAdminClient } from "../../supabase/functions/inferyard-feedback/handler";
import {
  parseFeedbackTicket, redactSecretString, sanitizeDiagnostics, sanitizeMultiline, sanitizeSingleLine,
} from "../../supabase/functions/inferyard-feedback/validate";

const USER_ID = "11111111-1111-1111-1111-111111111111";
const FB_DEPS = { parseTicket: parseFeedbackTicket, validateScreenshots: validateScreenshotFiles, extractOwnedPaths: extractOwnedAttachmentPaths };

function makeTicket(overrides: Partial<HydratedFeedbackTicket> = {}): HydratedFeedbackTicket {
  return {
    id: 42, user_id: USER_ID, schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
    source: "studio", category: "bug", title: "Metal OOM", description: "Repro details",
    status: "open", error_code: "ERR_OOM", app_version: "0.4.2", os_platform: "darwin-arm64",
    hardware_label: "Apple M4 Max", hardware_class: "apple-m4-max", diagnostics: null,
    attachments: [], admin_reply: "", admin_replied_at: null, admin_replied_by: null,
    github_issue_repo: null, github_issue_number: null, github_issue_url: null,
    created_at: "2026-12-13T10:00:00.000Z", updated_at: "2026-12-13T10:00:00.000Z",
    github_login: "alice", avatar_url: "", ...overrides,
  };
}

function makeMockFeedbackDb(stored: FeedbackTicketRow, patches: Array<Record<string, unknown>> = []): FeedbackDbClient {
  return {
    from(table: string) {
      if (table === "user_profiles") {
        return { select: () => ({ in: async () => ({ data: [{ user_id: USER_ID, github_login: "alice", avatar_url: "" }], error: null }) }) };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...stored }, error: null }) }) }),
        update: (patch: Record<string, unknown>) => {
          patches.push(patch);
          Object.assign(stored, patch);
          return { eq: () => ({ select: () => ({ single: async () => ({ data: { ...stored }, error: null }) }) }) };
        },
      };
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

function makePng(w: number, h: number): Uint8Array {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const v = new DataView(b.buffer);
  v.setUint32(8, 13, false);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  v.setUint32(16, w, false);
  v.setUint32(20, h, false);
  return b;
}

function makeJpeg(w: number, h: number): Uint8Array {
  const b = new Uint8Array(23);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08], 0);
  b[13] = (h >> 8) & 0xff; b[14] = h & 0xff; b[15] = (w >> 8) & 0xff; b[16] = w & 0xff;
  b[21] = 0xff; b[22] = 0xd9;
  return b;
}

function makeWebp(kind: "VP8 " | "VP8L" | "VP8X", w: number, h: number): Uint8Array {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50], 8);
  b.set([...kind].map((c) => c.charCodeAt(0)), 12);
  if (kind === "VP8 ") {
    b[20] = 0x00; b.set([0x9d, 0x01, 0x2a], 23);
    b[26] = w & 0xff; b[27] = (w >> 8) & 0x3f; b[28] = h & 0xff; b[29] = (h >> 8) & 0x3f;
  } else if (kind === "VP8L") {
    b[20] = 0x2f;
    const bits = ((w - 1) | ((h - 1) << 14)) >>> 0;
    b[21] = bits & 0xff; b[22] = (bits >>> 8) & 0xff; b[23] = (bits >>> 16) & 0xff; b[24] = (bits >>> 24) & 0xff;
  } else {
    const ww = w - 1; const hh = h - 1;
    b[24] = ww & 0xff; b[25] = (ww >> 8) & 0xff; b[26] = (ww >> 16) & 0xff;
    b[27] = hh & 0xff; b[28] = (hh >> 8) & 0xff; b[29] = (hh >> 16) & 0xff;
  }
  return b;
}

const arbSecretToken = fc.oneof(
  fc.stringMatching(/^[A-Za-z0-9._~+/-]{12,24}$/).map((t) => ({ full: `Bearer ${t}`, secret: t })),
  fc.stringMatching(/^[A-Za-z0-9+/]{12,24}$/).map((t) => ({ full: `Basic ${t}`, secret: t })),
  fc.stringMatching(/^[A-Za-z0-9_-]{14,24}$/).map((t) => ({ full: `sk-proj-${t}`, secret: `sk-proj-${t}` })),
  fc.stringMatching(/^[A-Za-z0-9]{12,24}$/).map((t) => ({ full: `hf_${t}`, secret: `hf_${t}` })),
  fc.stringMatching(/^[A-Za-z0-9_]{16,24}$/).map((t) => ({ full: `ghp_${t}`, secret: `ghp_${t}` })),
  fc.stringMatching(/^[A-Za-z0-9_]{22,30}$/).map((t) => ({ full: `github_pat_${t}`, secret: `github_pat_${t}` })),
  fc.tuple(fc.stringMatching(/^[A-Za-z0-9_-]{12,18}$/), fc.stringMatching(/^[A-Za-z0-9_-]{12,18}$/), fc.stringMatching(/^[A-Za-z0-9_-]{12,18}$/))
    .map(([a, b, c]) => ({ full: `eyJ${a}.${b}.${c}`, secret: `eyJ${a}.${b}.${c}` })),
  fc.tuple(fc.stringMatching(/^[a-z]{4,8}$/), fc.stringMatching(/^[A-Za-z0-9]{8,14}$/))
    .map(([u, p]) => ({ full: `https://${u}:${p}@proxy.internal:8080/v1`, secret: p })),
);

describe("WEB-33-01: feedback_secret_redaction_and_issue_diagnostics_isolation", () => {
  it("redacts secrets idempotently, sanitizes diagnostics, isolates sentinels, and caps fallback URLs at 6000 bytes", async () => {
    await fc.assert(
      fc.property(
        arbSecretToken,
        fc.constantFrom("token", "secret", "password", "api_key", "authorization", "cookie"),
        fc.stringMatching(/^[A-Za-z0-9]{6,14}$/),
        fc.integer({ min: 0, max: 18 }),
        fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
        (tok, sensitiveKey, sensitiveVal, depth, nonFinite) => {
          const text = `prefix ${tok.full} suffix`;
          const once = redactSecretString(text);
          expect(once).not.toContain(tok.secret);
          expect(redactSecretString(once)).toBe(once);
          let nested: Record<string, unknown> = { leaf: `log=${tok.full}`, badNum: nonFinite };
          for (let i = 0; i < depth; i += 1) nested = { child: nested };
          const out = sanitizeDiagnostics({ [sensitiveKey]: sensitiveVal, log: text, badNum: nonFinite, nested })!;
          expect(out[sensitiveKey]).toBe("[REDACTED]");
          expect(out.badNum).toBeNull();
          const serialized = JSON.stringify(out);
          expect(serialized).not.toContain(tok.secret);
          expect(serialized).not.toContain(sensitiveVal);
          if (depth >= 12) expect(serialized).toContain("[TRUNCATED]");
        },
      ),
      { numRuns: 120 },
    );

    const arbLongDesc = fc.array(fc.constantFrom("中文测试", "hello ", "🚀", "line\n", "a".repeat(20)), { minLength: 0, maxLength: 220 }).map((p) => p.join("").slice(0, 4000));
    await fc.assert(
      fc.property(fc.stringMatching(/^DIAG_SENTINEL_[A-Z0-9]{10,16}$/), arbLongDesc, fc.constantFrom("evolocal/inferyard" as const, "evolocal/website" as const), (sentinel, description, repo) => {
        const ticket = makeTicket({ description, diagnostics: { log_tail: sentinel, nested: { secret: sentinel } } });
        expect(formatGitHubIssueMarkdown(ticket)).not.toContain(sentinel);
        const url = buildGitHubIssueFallbackUrl(repo, ticket);
        expect(Buffer.byteLength(url, "utf8")).toBeLessThanOrEqual(6000);
        const parsed = new URL(url);
        expect(parsed.origin).toBe("https://github.com");
        expect(parsed.pathname).toBe(`/${repo}/issues/new`);
        expect(url).not.toContain(sentinel);
        expect(parsed.searchParams.get("body") ?? "").not.toContain(sentinel);
      }),
      { numRuns: 120 },
    );
  });
});

describe("WEB-33-02: feedback_unicode_codepoint_length_and_sanitization_parity", () => {
  it("matches single-line/multiline sanitization across web & edge and enforces astral code-point bounds", async () => {
    const arbCtrlMix = fc.array(fc.constantFrom("a", "中", "\u{20000}", "🚀", "\r", "\n", "\r\n", "\t", "\u0000", "\u0007", "\u001b", "\u007f", " "), { maxLength: 50 }).map((a) => a.join(""));
    await fc.assert(
      fc.property(arbCtrlMix, (raw) => {
        const sWeb = sanitizeSingleLineText(raw);
        expect(sWeb).toBe(sanitizeSingleLine(raw));
        expect(sanitizeSingleLineText(sWeb)).toBe(sWeb);
        expect(sWeb).not.toMatch(/[\r\n\t\u0000-\u001F\u007F]/);
        const mWeb = sanitizeMultilineText(raw);
        expect(mWeb).toBe(sanitizeMultiline(raw));
        expect(sanitizeMultilineText(mWeb)).toBe(mWeb);
        expect(mWeb).not.toMatch(/[\r\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
      }),
      { numRuns: 150 },
    );

    const makeAstral = (cpLen: number, n: number) => `${"\u{20000}".repeat(Math.min(cpLen, n))}${"a".repeat(Math.max(0, cpLen - n))}`;
    await fc.assert(
      fc.property(
        fc.constantFrom({ field: "title" as const, max: FEEDBACK_TITLE_MAX_LEN }, { field: "description" as const, max: FEEDBACK_DESCRIPTION_MAX_LEN }, { field: "hardware_label" as const, max: 160 }),
        fc.constantFrom(-1, 0, 1),
        fc.integer({ min: 2, max: 20 }),
        ({ field, max }, delta, astralCount) => {
          const text = makeAstral(max + delta, astralCount);
          expect(codePointLength(text)).toBe(max + delta);
          expect(text.length).toBeGreaterThan(max);
          const payload = { schema_version: FEEDBACK_TICKET_SCHEMA_VERSION, source: "web", category: "bug", title: "base", [field]: text };
          const zodOk = feedbackTicketInputSchema.safeParse(payload).success;
          let edgeOk = false;
          try { parseFeedbackTicket(payload); edgeOk = true; } catch { edgeOk = false; }
          expect(zodOk).toBe(edgeOk);
          expect(zodOk).toBe(delta <= 0);
        },
      ),
      { numRuns: 120 },
    );

    await fc.assert(
      fc.property(fc.constantFrom(-1, 0, 1), fc.integer({ min: 2, max: 20 }), (delta, astralCount) => {
        const reply = makeAstral(FEEDBACK_ADMIN_REPLY_MAX_LEN + delta, astralCount);
        expect(codePointLength(reply)).toBe(FEEDBACK_ADMIN_REPLY_MAX_LEN + delta);
        expect(reply.length).toBeGreaterThan(FEEDBACK_ADMIN_REPLY_MAX_LEN);
        expect(validateFeedbackUpdate({ id: 1, adminReply: reply }).ok).toBe(delta <= 0);
      }),
      { numRuns: 100 },
    );
  });
});

describe("WEB-33-04: feedback_status_preservation_and_safe_me_hash_redirect", () => {
  it("preserves status on issue creation, tracks reply metadata, and validates issue URLs & /me hashes", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("open", "investigating", "resolved", "closed"), fc.integer({ min: 1, max: 9999 }), async (status, num) => {
        const stored: FeedbackTicketRow = { ...makeTicket({ status }) };
        const patches: Array<Record<string, unknown>> = [];
        const fakeFetch: typeof fetch = async () => new Response(JSON.stringify({ number: num, html_url: `https://github.com/evolocal/inferyard/issues/${num}` }), { status: 201 });
        const res = await handleFeedbackAction(makeMockFeedbackDb(stored, patches), { githubLogin: "admin" }, "feedback.create_github_issue", { id: stored.id, repo: "evolocal/inferyard" }, { GITHUB_ISSUES_TOKEN: "tok" }, fakeFetch);
        expect(res?.status).toBe(200);
        expect(Object.keys(patches[0]!).sort()).toEqual(["github_issue_number", "github_issue_repo", "github_issue_url", "updated_at"]);
        expect(stored.status).toBe(status);
      }),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9 ]{0,20}$/), fc.stringMatching(/^[A-Za-z0-9 ]{0,20}$/), async (initRaw, nextRaw) => {
        const init = initRaw.trim(); const next = nextRaw.trim();
        const origAt = init ? "2026-12-01T00:00:00.000Z" : null; const origBy = init ? "prev-admin" : null;
        const stored: FeedbackTicketRow = { ...makeTicket({ admin_reply: init, admin_replied_at: origAt, admin_replied_by: origBy }) };
        const res = await handleFeedbackAction(makeMockFeedbackDb(stored), { githubLogin: "new-admin" }, "feedback.update", { id: stored.id, adminReply: nextRaw }, {});
        expect(res?.status).toBe(200);
        if (next === init) { expect(stored.admin_replied_at).toBe(origAt); expect(stored.admin_replied_by).toBe(origBy); }
        else if (next === "") { expect(stored.admin_replied_at).toBeNull(); expect(stored.admin_replied_by).toBeNull(); }
        else { expect(stored.admin_replied_at).not.toBeNull(); expect(stored.admin_replied_by).toBe("new-admin"); }
      }),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_.-]{1,12}$/), fc.stringMatching(/^[A-Za-z0-9_.-]{1,12}$/), fc.integer({ min: 1, max: 999_999 }), fc.boolean(), (o, r, n, sl) => {
        expect(parseGitHubIssueUrl(`https://github.com/${o}/${r}/issues/${n}${sl ? "/" : ""}`)).toEqual({ repo: `${o}/${r}`, issueNumber: n, url: `https://github.com/${o}/${r}/issues/${n}` });
      }),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom("http://github.com/a/b/issues/1", "https://github.com/a/b/pull/1", "https://github.com/a/b/issues/0", "https://evil.com/a/b/issues/1")), (raw) => {
        const parsed = parseGitHubIssueUrl(raw);
        const valid = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/[1-9]\d*\/?$/.test(raw.trim());
        if (!valid) expect(parsed).toBeNull();
        else if (parsed) expect(parsed.url.endsWith("/")).toBe(false);
      }),
      { numRuns: 150 },
    );

    await fc.assert(
      fc.property(
        fc.oneof(fc.integer({ min: 0, max: 999999 }).map((n) => `#feedback-${n}`), fc.string(), fc.constantFrom("#//evil.com", "#feedback-1?x=1", "#feedback-abc", "")),
        fc.constantFrom("en" as const, "zh" as const),
        (hash, locale) => {
          const base = localizePath("/me", locale);
          expect(resolveMeSignInNextPath(hash, locale)).toBe(/^#feedback-\d+$/.test(hash) ? `${base}${hash}` : base);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("WEB-44-01: supabase_cli_version_parse_and_query_flag_safety", () => {
  it("parses first semver major version safely and emits safe v2/v3 CLI flags", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 99 }), fc.integer({ min: 0, max: 20 }), fc.boolean(), (m1, min1, pat1, m2, hasV) => {
        expect(parseSupabaseMajorVersion(`supabase ${hasV ? "v" : ""}${m1}.${min1}.${pat1}\nnew version v${m2}.9.9`)).toBe(m1);
      }),
      { numRuns: 120 },
    );
    await fc.assert(
      fc.property(fc.oneof(fc.constant(null), fc.constant(undefined), fc.string({ maxLength: 60 })), (raw) => {
        const res = parseSupabaseMajorVersion(raw as string | null | undefined);
        const m = typeof raw === "string" ? /\bv?(\d+)\.\d+\.\d+\b/.exec(raw) : null;
        if (!m) expect(res).toBeNull();
        else { const n = Number.parseInt(m[1]!, 10); expect(res).toBe(Number.isSafeInteger(n) ? n : null); }
      }),
      { numRuns: 150 },
    );
    await fc.assert(
      fc.property(
        fc.stringMatching(/^\/[a-z0-9/_-]{1,20}$/),
        fc.stringMatching(/^\/[a-z0-9/_-]{1,20}\.sql$/),
        fc.constantFrom("read-only" as const, "write" as const),
        fc.oneof(fc.constant(null), fc.constant(undefined), fc.integer({ min: 0, max: 10 }), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY)),
        (workdir, sqlPath, mode, cliMajorVersion) => {
          const args = buildSupabaseDbQueryArgs({ workdir, sqlPath, mode, cliMajorVersion });
          expect(args).toContain(workdir);
          expect(args).toContain(sqlPath);
          const isV2 = typeof cliMajorVersion === "number" && Number.isFinite(cliMajorVersion) && cliMajorVersion < 3;
          if (isV2) { expect(args).toContain("--linked"); expect(args).not.toContain("--remote"); }
          else { expect(args).toContain("--remote"); expect(args).toContain(mode === "read-only" ? "--read-only" : "--yes"); if (mode === "read-only") expect(args).not.toContain("--yes"); }
        },
      ),
      { numRuns: 120 },
    );
    await fc.assert(
      fc.property(fc.string().filter((s) => s !== "read-only" && s !== "write"), (badMode) => {
        expect(() => buildSupabaseDbQueryArgs({ workdir: "/w", sqlPath: "/q.sql", mode: badMode as "read-only" })).toThrow();
      }),
      { numRuns: 100 },
    );
  });
});

describe("WEB-55-01: private_attachment_url_redacted_across_all_issue_fields", () => {
  it("redacts private attachment URLs idempotently across all ticket fields in markdown and fallback URL", async () => {
    const fields = ["title", "description", "error_code", "app_version", "os_platform", "hardware_label", "hardware_class", "github_login"] as const;
    await fc.assert(
      fc.property(
        fc.constantFrom("sign", "authenticated", "public"),
        fc.stringMatching(/^[a-z0-9]{4,12}\.supabase\.co$/),
        fc.uuid(),
        fc.integer({ min: 1, max: 9999 }),
        fc.stringMatching(/^SECRET_TOK_[A-Za-z0-9_-]{12,24}$/),
        fc.constantFrom(...fields),
        (segment, host, uid, tid, token, field) => {
          const privUrl = `https://${host}/storage/v1/object/${segment}/feedback-attachments/${uid}/${tid}/shot.png?token=${token}`;
          const redacted = redactPrivateAttachmentUrls(`see ${privUrl} end`);
          expect(redacted).not.toContain("/storage/v1/object/");
          expect(redacted).not.toContain(token);
          expect(redactPrivateAttachmentUrls(redacted)).toBe(redacted);
          const ticket = makeTicket({ [field]: `prefix ${privUrl}` });
          const md = formatGitHubIssueMarkdown(ticket);
          expect(md).not.toContain("/storage/v1/object/");
          expect(md).not.toContain(token);
          const fallback = decodeURIComponent(buildGitHubIssueFallbackUrl("evolocal/inferyard", ticket));
          expect(fallback).not.toContain("/storage/v1/object/");
          expect(fallback).not.toContain(token);
        },
      ),
      { numRuns: 120 },
    );
  });
});

describe("WEB-55-02: feedback_attachment_ownership_filename_and_magic_byte_safety", () => {
  it("enforces path ownership isolation, safe filenames, magic-byte sniffing, and file validation limits", async () => {
    await fc.assert(
      fc.property(
        fc.uuid(),
        fc.uuid(),
        fc.array(
          fc.oneof(
            fc.stringMatching(/^[0-9]{1,4}\/[a-z0-9_-]{1,10}\.png$/).map((s) => ({ k: "owned" as const, s })),
            fc.stringMatching(/^[0-9]{1,4}\/[a-z0-9_-]{1,10}\.png$/).map((s) => ({ k: "foreign" as const, s })),
            fc.constantFrom("../escape.png", "1/..\\x.png", "1/bad\u0007.png").map((s) => ({ k: "bad" as const, s })),
          ),
          { maxLength: 8 },
        ),
        (owner, other, specs) => {
          const raw = specs.map((sp) => ({
            path: sp.k === "foreign" ? `${other}/${sp.s}` : `${owner}/${sp.s}`,
            filename: "a.png", content_type: "image/png", size_bytes: 100, width: 10, height: 10,
          }));
          expect(parseStoredAttachments(raw).length).toBeLessThanOrEqual(MAX_FEEDBACK_ATTACHMENTS);
          const owned = extractOwnedAttachmentPaths(raw, owner);
          expect(owned.length).toBeLessThanOrEqual(MAX_FEEDBACK_ATTACHMENTS);
          expect(new Set(owned).size).toBe(owned.length);
          for (const p of owned) { expect(p.startsWith(`${owner}/`)).toBe(true); expect(p).not.toMatch(/\.\.|\\|[\u0000-\u001F\u007F]/); }
        },
      ),
      { numRuns: 120 },
    );

    await fc.assert(
      fc.property(fc.string({ maxLength: 200 }), fc.constantFrom("png" as const, "jpg" as const, "webp" as const), fc.integer({ min: 0, max: 5 }), (raw, ext, idx) => {
        const out = sanitizeAttachmentFilename(raw, ext, idx);
        expect(out.length).toBeGreaterThan(0);
        expect(Array.from(out).length).toBeLessThanOrEqual(MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN);
        expect(out.startsWith(".")).toBe(false);
        expect(out).not.toMatch(/[\\/]|[\u0000-\u001F\u007F]/);
      }),
      { numRuns: 150 },
    );

    await fc.assert(
      fc.property(fc.constantFrom("png", "jpg", "VP8 ", "VP8L", "VP8X"), fc.integer({ min: 1, max: 4096 }), fc.integer({ min: 1, max: 4096 }), (fmt, w, h) => {
        const bytes = fmt === "png" ? makePng(w, h) : fmt === "jpg" ? makeJpeg(w, h) : makeWebp(fmt, w, h);
        const content_type = fmt === "png" ? "image/png" : fmt === "jpg" ? "image/jpeg" : "image/webp";
        expect(detectImageFormatAndDimensions(bytes)).toMatchObject({ content_type, width: w, height: h });
      }),
      { numRuns: 120 },
    );

    await fc.assert(
      fc.property(
        fc.oneof(
          fc.uint8Array({ minLength: 0, maxLength: 64 }).filter((b) => b[0] !== 0x89 && b[0] !== 0xff && b[0] !== 0x52),
          fc.constantFrom(makePng(0, 10), makeJpeg(10, 0), makePng(10, 10).slice(0, 12)),
        ),
        (badBytes) => { expect(detectImageFormatAndDimensions(badBytes)).toBeNull(); },
      ),
      { numRuns: 120 },
    );

    const pngFile = (name: string): ScreenshotFileLike => { const b = makePng(16, 16); return { name, size: b.byteLength, arrayBuffer: async () => b.slice().buffer }; };
    expect(await validateScreenshotFiles([pngFile("1"), pngFile("2"), pngFile("3"), pngFile("4")])).toMatchObject({ ok: false, status: 400, error: "too_many_screenshots" });
    expect(await validateScreenshotFiles([{ name: "e.png", size: 0, arrayBuffer: async () => new ArrayBuffer(0) }])).toMatchObject({ ok: false, error: "empty_screenshot" });
    expect(await validateScreenshotFiles([{ name: "big.png", size: MAX_FEEDBACK_ATTACHMENT_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(1) }])).toMatchObject({ ok: false, status: 413, error: "screenshot_too_large" });
    expect(await validateScreenshotFiles([{ name: "fake.png", size: 4, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }])).toMatchObject({ ok: false, error: "invalid_screenshot_type" });
  });
});

describe("WEB-55-03: feedback_handler_upload_rollback_and_delete_ordering", () => {
  it("handles upload/DB failure rollback and storage-before-DB delete ordering deterministically", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 1, max: 3 }), fc.integer({ min: 0, max: 3 }), fc.boolean(), fc.boolean(), async (k, rawFailIdx, storageOk, rbOk) => {
          const failAt = rawFailIdx >= k ? "db" : rawFailIdx;
          const attempted: string[] = [];
          let removed: string[] = [];
          let rbArgs: Record<string, unknown> | undefined;
          let upIdx = 0;

          const adminClient: FeedbackAdminClient = {
            auth: { getUser: async () => ({ data: { user: { id: USER_ID, identities: [{ provider: "github" }] } }, error: null }) },
            async rpc(fn, params) {
              if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
              if (fn === "ingest_feedback_ticket") return { data: { outcome: "created", ticket_id: 77, status: "open", http_status: 201 }, error: null };
              if (fn === "rollback_feedback_ticket") { rbArgs = params; return rbOk ? { data: true, error: null } : { data: false, error: { message: "rb_err" } }; }
              return { data: null, error: null };
            },
            from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: "db_fail" } }) }) }) }) }),
            storage: {
              from: () => ({
                upload: async (path) => { attempted.push(path); return failAt === upIdx++ ? { data: null, error: { message: "up_fail" } } : { data: { path }, error: null }; },
                remove: async (paths) => { removed = paths; return storageOk ? { data: [], error: null } : { data: null, error: { message: "rm_fail" } }; },
              }),
            },
          };

          const fd = new FormData();
          fd.set("payload", JSON.stringify({ schema_version: "feedback-ticket.v1", source: "web", category: "bug", title: "Bug" }));
          for (let i = 0; i < k; i += 1) fd.append("screenshots", new File([makePng(16, 16).slice().buffer], `s${i}.png`, { type: "image/png" }));
          const res = await handleFeedbackRequest(new Request("https://example.com/fn", { method: "POST", headers: { Authorization: "Bearer ok" }, body: fd }), { adminClient, ...FB_DEPS });
          expect(res.status).toBe(500);
          expect(removed).toEqual(attempted);
          expect(rbArgs).toEqual({ p_user_id: USER_ID, p_ticket_id: 77 });
          expect(await res.json()).toEqual(storageOk && rbOk ? { error: "screenshot_upload_failed", rolled_back: true } : { error: "screenshot_upload_incomplete", ticket_id: 77, rolled_back: rbOk });
        }),
        { numRuns: 100 },
      );

      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 0, max: 3 }), fc.boolean(), async (attCount, storageOk) => {
          const order: string[] = [];
          const attachments = Array.from({ length: attCount }, (_, i) => ({
            path: `${USER_ID}/55/shot-${i}.png`, filename: `shot-${i}.png`, content_type: "image/png", size_bytes: 123, width: 10, height: 10,
          }));
          const adminClient: FeedbackAdminClient = {
            auth: { getUser: async () => ({ data: { user: { id: USER_ID, identities: [{ provider: "github" }] } }, error: null }) },
            rpc: async () => ({ data: null, error: null }),
            from: () => ({
              select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 55, user_id: USER_ID, attachments }, error: null }) }) }) }),
              delete: () => { order.push("db.delete"); return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 55 }], error: null }) }) }) }; },
            }),
            storage: {
              from: () => ({
                upload: async () => ({ data: null, error: null }),
                remove: async () => { order.push("storage.remove"); return storageOk ? { data: [], error: null } : { data: null, error: { message: "rm_fail" } }; },
              }),
            },
          };

          const res = await handleFeedbackRequest(new Request("https://example.com/fn?id=55", { method: "DELETE", headers: { Authorization: "Bearer ok" } }), { adminClient, ...FB_DEPS });
          if (attCount > 0 && !storageOk) { expect(res.status).toBe(502); expect(await res.json()).toEqual({ error: "attachment_cleanup_failed" }); expect(order).toEqual(["storage.remove"]); }
          else { expect(res.status).toBe(200); expect(await res.json()).toEqual({ outcome: "deleted", ticket_id: 55 }); expect(order).toEqual(attCount > 0 ? ["storage.remove", "db.delete"] : ["db.delete"]); }
        }),
        { numRuns: 100 },
      );
    } finally {
      errSpy.mockRestore();
    }
  });
});
