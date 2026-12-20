import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  connection: vi.fn(async () => undefined),
}));

import { GET as getAgentSkillsIndex } from "@/app/.well-known/agent-skills/index.json/route";
import { resolveSafeNext } from "@/lib/safe-next";
import { buildAgentSkillsBundle } from "@/modules/agent-ready/skills";
import { canonicalizeUrl as canonicalizeUrlApp, sha1 as sha1App } from "@/modules/ingest/normalize";
import { toSearchField as toSearchFieldApp } from "@/modules/search/tokenize";
import { resolveIsPreviewBuild } from "../../scripts/build-cf-worker";
import { writeCategoryToolFiles } from "../../scripts/import-drafts";
import {
  canonicalizeUrl as canonicalizeUrlEdge,
  sha1Hex as sha1HexEdge,
  toSearchField as toSearchFieldEdge,
} from "../../supabase/functions/admin-api/helpers";
import {
  isWorkflowDispatchConfigured,
  triggerGitHubWorkflow,
} from "../../supabase/functions/admin-api/workflows";
import {
  computeStrongEtag,
  handlePublicBenchmarksRequest,
  matchesIfNoneMatch,
} from "../../supabase/functions/public-benchmarks/handler";

const ORIGIN = "https://evolocal.ai";
const PROBE_SCRIPT = path.resolve(process.cwd(), "scripts/review-probe.mjs");
const MATCHING_LOCKFILE = `${JSON.stringify({ name: "fixture-app", lockfileVersion: 3, packages: {} }, null, 2)}\n`;

describe("WEB-13-02: oauth_callback_next_url_no_open_redirect", () => {
  it("always resolves to a safe same-origin single-slash path and rejects open-redirect vectors", async () => {
    const arbNext = fc.oneof(
      fc.constant(null),
      fc.string({ maxLength: 80 }),
      fc.webUrl(),
      fc
        .tuple(
          fc.constantFrom("//", "/\\", "\\", "https://evil.test/", "javascript:", "/%2f/", "/me?", "/zh/benchmarks#", "/\t/", "/\n/", "/\r/"),
          fc.string({ maxLength: 50 }),
        )
        .map(([prefix, suffix]) => `${prefix}${suffix}`),
    );

    await fc.assert(
      fc.property(arbNext, (nextRaw) => {
        const result = resolveSafeNext(nextRaw);
        expect(result.startsWith("/")).toBe(true);
        expect(result.startsWith("//")).toBe(false);
        expect(result.includes("\\")).toBe(false);

        const parsed = new URL(result, ORIGIN);
        expect(parsed.origin).toBe(ORIGIN);
        const reparsed = new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, ORIGIN);
        expect(reparsed.origin).toBe(ORIGIN);

        if (nextRaw === null || !nextRaw.startsWith("/") || nextRaw.startsWith("//") || nextRaw.includes("\\")) {
          expect(result).toBe("/me");
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("WEB-16-01: admin_api_helper_parity_and_main_branch_guard", () => {
  it("keeps admin-api search tokenization, URL canonicalization, and SHA-1 strictly identical to app modules", async () => {
    const arbTextPart = fc.option(
      fc.oneof(
        fc.string({ maxLength: 40 }),
        fc
          .array(fc.constantFrom("本地", "推理", "模型", "的", "和", "llama.cpp", "Qwen3", "カタカナ", "ひらがな", "한국어", " ", "ＡＢＣ"), { maxLength: 10 })
          .map((a) => a.join("")),
      ),
      { nil: undefined },
    );

    await fc.assert(
      fc.property(fc.array(arbTextPart, { maxLength: 6 }), (parts) => {
        expect(toSearchFieldEdge(...parts)).toBe(toSearchFieldApp(...parts));
      }),
      { numRuns: 150 },
    );

    const arbUrl = fc.oneof(
      fc.webUrl(),
      fc.string({ maxLength: 50 }),
      fc
        .record({
          scheme: fc.constantFrom("http", "https"),
          host: fc.constantFrom("GitHub.com", "ARXIV.org", "youtu.be", "www.youtube.com", "example.com"),
          port: fc.constantFrom("", ":80", ":443", ":8080"),
          path: fc.constantFrom("/", "/a/b/", "/abs/2401.12345v2", "/pdf/cs/0102003v1", "/dQw4w9WgXcQ"),
          q: fc.constantFrom("", "?utm_source=x&a=1&fbclid=2", "?v=abc123&si=track", "?z=2&a=1&ref=hn"),
          hash: fc.constantFrom("", "#top", "#section-1"),
        })
        .map((u) => `${u.scheme}://${u.host}${u.port}${u.path}${u.q}${u.hash}`),
    );

    await fc.assert(
      fc.property(arbUrl, (u) => {
        expect(canonicalizeUrlEdge(u)).toBe(canonicalizeUrlApp(u));
      }),
      { numRuns: 150 },
    );

    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 200 }), async (s) => {
        expect(await sha1HexEdge(s)).toBe(sha1App(s));
      }),
      { numRuns: 120 },
    );
  });

  it("refuses workflow dispatch without calling fetch on non-main refs, malformed repos, or missing tokens", async () => {
    const arbRepo = fc.oneof(
      fc.tuple(fc.stringMatching(/^[A-Za-z0-9_.-]{1,10}$/), fc.stringMatching(/^[A-Za-z0-9_.-]{1,10}$/)).map(([o, r]) => `${o}/${r}`),
      fc.constantFrom("", "   ", "noslash", "a/b/c", "bad repo/name", "owner/repo?x=1", undefined),
    );
    const arbRef = fc.oneof(fc.constantFrom(undefined, "", "   ", "main", " main ", "dev", "staging", "release/v1", "MAIN"), fc.string({ maxLength: 16 }));
    const arbToken = fc.constantFrom(undefined, "", "   ", "ghp_validtoken1234");

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("deploy" as const, "ingest" as const),
        arbToken,
        arbRepo,
        arbRef,
        async (kind, token, repo, ref) => {
          const env = { GITHUB_DEPLOY_TOKEN: token, GITHUB_DEPLOY_REPO: repo, GITHUB_DEPLOY_REF: ref };
          const trimmedToken = token?.trim() ?? "";
          const trimmedRepo = repo?.trim() ?? "";
          const trimmedRef = ref?.trim() || "main";
          const expectedValid = Boolean(
            trimmedToken && trimmedRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmedRepo) && trimmedRef === "main",
          );
          expect(isWorkflowDispatchConfigured(env)).toBe(expectedValid);

          let fetchCalled = false;
          const fetchStub: typeof fetch = async (_input, init) => {
            fetchCalled = true;
            const parsedBody = JSON.parse(String(init?.body ?? "{}")) as { ref?: string };
            expect(parsedBody.ref).toBe("main");
            return new Response(null, { status: 204 });
          };
          const result = await triggerGitHubWorkflow(kind, env, {}, fetchStub);
          expect(result.ok).toBe(expectedValid);
          expect(fetchCalled).toBe(expectedValid);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("WEB-58-01: draft_import_sharding_roundtrip_and_size_bounds", () => {
  it("shards tools losslessly within byte limits and removes stale files only for the target category", async () => {
    const categories = ["inference", "chat", "rag", "agent", "image", "av", "models", "resources"] as const;
    const arbTool = fc.record({
      slug: fc.stringMatching(/^[a-z0-9]{3,12}$/),
      name: fc.stringMatching(/^[A-Za-z0-9 -]{3,20}$/),
      summary: fc.array(fc.constantFrom("本地模型", "inference ", "GPU VRAM ", "0123456789"), { minLength: 5, maxLength: 60 }).map((a) => a.join("")),
    });

    await fc.assert(
      fc.property(
        fc.constantFrom(...categories),
        fc.array(arbTool, { minLength: 1, maxLength: 35 }),
        (category, tools) => {
          const otherCat = categories.find((c) => c !== category)!;
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prop-draft-shard-"));
          try {
            fs.writeFileSync(path.join(dir, `${category}.json`), '{"tools":[]}\n');
            fs.writeFileSync(path.join(dir, `${category}-1.json`), '{"tools":[]}\n');
            fs.writeFileSync(path.join(dir, `${category}-99.json`), '{"tools":[]}\n');
            fs.writeFileSync(path.join(dir, `${otherCat}.json`), '{"tools":["keep"]}\n');
            fs.writeFileSync(path.join(dir, `${otherCat}-1.json`), '{"tools":["keep1"]}\n');

            const files = writeCategoryToolFiles(dir, category, tools);
            const singleBytes = Buffer.byteLength(`${JSON.stringify({ tools }, null, 2)}\n`, "utf8");
            if (singleBytes <= 11_000) {
              expect(files).toEqual([`${category}.json`]);
            } else {
              expect(files).toEqual(files.map((_, i) => `${category}-${i + 1}.json`));
            }

            const reconstructed: unknown[] = [];
            for (const f of files) {
              const raw = fs.readFileSync(path.join(dir, f), "utf8");
              const parsed = JSON.parse(raw) as { tools: unknown[] };
              if (files.length > 1 && parsed.tools.length > 1) {
                expect(Buffer.byteLength(raw, "utf8")).toBeLessThanOrEqual(9_500);
              }
              reconstructed.push(...parsed.tools);
            }
            expect(reconstructed).toEqual(tools);

            const onDisk = fs.readdirSync(dir).sort();
            const catFiles = onDisk.filter((n) => new RegExp(`^${category}(?:-\\d+)?\\.json$`).test(n));
            expect(catFiles).toEqual([...files].sort());
            expect(fs.readFileSync(path.join(dir, `${otherCat}.json`), "utf8")).toBe('{"tools":["keep"]}\n');
            expect(fs.readFileSync(path.join(dir, `${otherCat}-1.json`), "utf8")).toBe('{"tools":["keep1"]}\n');
          } finally {
            fs.rmSync(dir, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 30 },
    );
  });
});

describe("WEB-64-01: public_benchmarks_etag_canonicalization_and_cdn_boundary", () => {
  it("implements RFC 9110 weak/strong If-None-Match comparison accurately", async () => {
    const arbTag = fc.stringMatching(/^[a-f0-9]{8,32}$/).map((hex) => `"${hex}"`);

    await fc.assert(
      fc.property(
        arbTag,
        fc.array(fc.oneof(arbTag, fc.constant('"a,b"'), fc.constant('W/"other"')), { maxLength: 5 }),
        fc.boolean(),
        (target, others, weak) => {
          const disjoint = others.filter((o) => o !== target && o !== `W/${target}`);
          expect(matchesIfNoneMatch("*", target)).toBe(true);
          expect(matchesIfNoneMatch(target, target)).toBe(true);
          expect(matchesIfNoneMatch(`W/${target}`, target)).toBe(true);
          expect(matchesIfNoneMatch(null, target)).toBe(false);
          expect(matchesIfNoneMatch("   ", target)).toBe(false);
          expect(matchesIfNoneMatch(disjoint.join(", "), target)).toBe(false);

          const withMatch = [...disjoint, weak ? `W/${target}` : target].join(" , ");
          expect(matchesIfNoneMatch(withMatch, target)).toBe(true);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("canonicalizes key order for identical strong ETags, serves 304/HEAD cleanly, and never forwards Auth/Cookie", async () => {
    const arbRow = fc.record({
      artifact_id: fc.stringMatching(/^[a-z0-9-]{3,12}$/),
      sample_count: fc.integer({ min: 1, max: 50 }),
      median_tps: fc.double({ min: 1, max: 500, noNaN: true, noDefaultInfinity: true }),
      nested: fc.record({ b: fc.integer({ min: 0, max: 10 }), a: fc.stringMatching(/^[a-z]{1,6}$/) }),
    });

    await fc.assert(
      fc.asyncProperty(
        arbRow,
        fc.stringMatching(/^SECRET_AUTH_[A-Za-z0-9]{8,16}$/),
        fc.stringMatching(/^SECRET_COOKIE_[A-Za-z0-9]{8,16}$/),
        async (row, authSecret, cookieSecret) => {
          const reversedRow = {
            nested: { a: row.nested.a, b: row.nested.b },
            median_tps: row.median_tps,
            sample_count: row.sample_count,
            artifact_id: row.artifact_id,
          };

          const makeFetch = (payloadRow: Record<string, unknown>, seenHeaders: Headers[]): typeof fetch =>
            async (_url, init) => {
              seenHeaders.push(new Headers(init?.headers));
              return new Response(JSON.stringify([payloadRow]), {
                status: 200,
                headers: { "Content-Type": "application/json", "Content-Range": "0-0/1" },
              });
            };

          const seenA: Headers[] = [];
          const depsA = { supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "sb_publishable_anon", fetchImpl: makeFetch(row, seenA) };
          const reqHeaders = { Authorization: `Bearer ${authSecret}`, Cookie: `sid=${cookieSecret}` };
          const resA = await handlePublicBenchmarksRequest(new Request("https://edge.test/public", { headers: reqHeaders }), depsA);
          expect(resA.status).toBe(200);
          const bodyA = new Uint8Array(await resA.arrayBuffer());
          const etagA = resA.headers.get("ETag")!;
          expect(etagA).toBe(await computeStrongEtag(bodyA));

          for (const h of seenA) {
            expect(h.get("Cookie")).toBeNull();
            expect(h.get("Authorization")).toBeNull();
          }

          const resB = await handlePublicBenchmarksRequest(new Request("https://edge.test/public"), {
            supabaseUrl: "https://proj.supabase.co",
            supabaseAnonKey: "sb_publishable_anon",
            fetchImpl: makeFetch(reversedRow, []),
          });
          expect(resB.headers.get("ETag")).toBe(etagA);

          const res304 = await handlePublicBenchmarksRequest(
            new Request("https://edge.test/public", { headers: { "If-None-Match": `W/${etagA}` } }),
            { supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "sb_publishable_anon", fetchImpl: makeFetch(row, []) },
          );
          expect(res304.status).toBe(304);
          expect(await res304.text()).toBe("");
          expect(res304.headers.get("ETag")).toBe(etagA);

          const resHead = await handlePublicBenchmarksRequest(
            new Request("https://edge.test/public", { method: "HEAD" }),
            { supabaseUrl: "https://proj.supabase.co", supabaseAnonKey: "sb_publishable_anon", fetchImpl: makeFetch(row, []) },
          );
          expect(resHead.status).toBe(200);
          expect(await resHead.text()).toBe("");
          expect(resHead.headers.get("ETag")).toBe(etagA);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("WEB-67-01: cf_worker_preview_build_env_precedence", () => {
  it("resolves preview vs production build with strict explicit/env/branch precedence", async () => {
    const arbVal = fc.option(fc.oneof(fc.constantFrom("true", "false", "1", "0", "", "   ", "main", " main ", "pr-42", "feature/x"), fc.string({ maxLength: 12 })), {
      nil: undefined,
    });

    await fc.assert(
      fc.property(
        fc.option(fc.boolean(), { nil: undefined }),
        arbVal,
        arbVal,
        arbVal,
        arbVal,
        (explicit, cfPreview, workersCi, ciBranch, prodBranch) => {
          const env = {
            CLOUDFLARE_PREVIEW_BUILD: cfPreview,
            WORKERS_CI: workersCi,
            WORKERS_CI_BRANCH: ciBranch,
            PRODUCTION_BRANCH: prodBranch,
          };
          const actual = resolveIsPreviewBuild(explicit, env);
          let expected: boolean;
          if (explicit !== undefined) expected = explicit;
          else if (cfPreview === "true" || cfPreview === "1") expected = true;
          else if (cfPreview === "false" || cfPreview === "0") expected = false;
          else if (workersCi === "1" || workersCi === "true") {
            const b = ciBranch?.trim();
            const p = (prodBranch ?? "main").trim();
            expected = Boolean(b && b !== p);
          } else expected = false;

          expect(actual).toBe(expected);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("WEB-67-02: agent_skills_digest_integrity_and_single_content_type", () => {
  it("produces verified SHA-256 digests and single Content-Type header across arbitrary origins", async () => {
    const prevSiteUrl = process.env.SITE_URL;
    delete process.env.SITE_URL;
    try {
      const arbOrigin = fc
        .tuple(
          fc.constantFrom("http", "https"),
          fc.stringMatching(/^[a-z0-9]{2,10}\.[a-z]{2,5}$/),
          fc.integer({ min: 0, max: 3 }),
        )
        .map(([scheme, host, slashes]) => ({
          origin: `${scheme}://${host}`,
          raw: `${scheme}://${host}${"/".repeat(slashes)}`,
        }));

      await fc.assert(
        fc.asyncProperty(arbOrigin, async ({ origin, raw }) => {
          const bundle = buildAgentSkillsBundle(raw);
          expect(bundle.index.skills.length).toBe(bundle.artifacts.length);
          expect(bundle.artifacts.length).toBeGreaterThan(0);

          for (let i = 0; i < bundle.artifacts.length; i += 1) {
            const art = bundle.artifacts[i]!;
            const entry = bundle.index.skills[i]!;
            const expectedDigest = `sha256:${createHash("sha256").update(Buffer.from(art.content, "utf8")).digest("hex")}`;
            expect(art.digest).toBe(expectedDigest);
            expect(entry.digest).toBe(expectedDigest);
            expect(entry.url).toBe(`/.well-known/agent-skills/${art.name}/SKILL.md`);
            expect(art.content).toContain(origin);
          }

          const res = await getAgentSkillsIndex(new Request(`${origin}/.well-known/agent-skills/index.json`));
          expect(res.status).toBe(200);
          expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
          expect(await res.json()).toEqual(bundle.index);
        }),
        { numRuns: 100 },
      );
    } finally {
      if (prevSiteUrl !== undefined) process.env.SITE_URL = prevSiteUrl;
    }
  });
});

describe("WEB-68-01: review_probe_sandbox_escape_and_pollution_guardrails", () => {
  const runGit = (cwd: string, args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  const initRepo = (dir: string) => {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".gitignore"), "ignored-dir/\n*.secret\n");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fixture-app", private: true }));
    fs.writeFileSync(path.join(dir, "package-lock.json"), MATCHING_LOCKFILE);
    fs.writeFileSync(path.join(dir, "src/index.txt"), "v1\n");
    runGit(dir, ["init", "-q"]);
    runGit(dir, ["config", "user.name", "Prop"]);
    runGit(dir, ["config", "user.email", "prop@example.com"]);
    runGit(dir, ["add", "."]);
    runGit(dir, ["commit", "-q", "-m", "init"]);
  };
  const makeDeps = (dir: string) => {
    fs.mkdirSync(path.join(dir, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(dir, "package-lock.json"), MATCHING_LOCKFILE);
  };
  const probe = (args: string[]) =>
    spawnSync(process.execPath, [PROBE_SCRIPT, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  it("blocks in-repo --out paths, committed/dirty symlinks, and tracked/untracked/gitignored repo writes", async () => {
    const arbSeg = fc.stringMatching(/^[a-z0-9]{2,8}$/);

    await fc.assert(
      fc.property(
        fc.array(arbSeg, { minLength: 1, maxLength: 3 }),
        fc.boolean(),
        fc.constantFrom("tracked" as const, "untracked" as const, "ignored" as const),
        (segs, commitSymlink, pollutionKind) => {
          const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prop-review-probe-"));
          try {
            const repo = path.join(tmp, "repo");
            const deps = path.join(tmp, "deps");
            const out = path.join(tmp, "out-sandbox");
            initRepo(repo);
            makeDeps(deps);

            // (1) --out inside target repo (including .. traversal) exits 2 without creating files inside repo.
            const insideOut = path.join(repo, segs[0]!, "..", ...segs);
            const insideRes = probe(["--repo", repo, "--out", insideOut]);
            expect(insideRes.status).toBe(2);
            expect(fs.existsSync(path.join(repo, segs[0]!))).toBe(false);

            // (2) Committed or dirty symlink causes non-zero exit BEFORE probe runs & preserves external marker.
            const extMarker = path.join(tmp, "external-marker.txt");
            fs.writeFileSync(extMarker, "untouched\n");
            const linkRel = path.join(...segs);
            fs.mkdirSync(path.join(repo, path.dirname(linkRel)), { recursive: true });
            fs.symlinkSync(extMarker, path.join(repo, linkRel));
            if (commitSymlink) {
              runGit(repo, ["add", linkRel]);
              runGit(repo, ["commit", "-q", "-m", "symlink"]);
            }
            const symProbe = path.join(tmp, "sym-probe.mjs");
            fs.writeFileSync(symProbe, `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(linkRel)}, "pwned");`);
            const symRes = probe(["--repo", repo, "--out", out, "--deps-from", deps, "--run", symProbe]);
            expect(symRes.status).toBe(1);
            expect(symRes.stderr).toContain("Repository symlink is not allowed");
            expect(fs.readFileSync(extMarker, "utf8")).toBe("untouched\n");

            // (3) Clean repo + probe writing to tracked, untracked, or gitignored file inside REVIEW_PROBE_REPO exits 3.
            const repo2 = path.join(tmp, "repo2");
            initRepo(repo2);
            const targetRel =
              pollutionKind === "tracked"
                ? "src/index.txt"
                : pollutionKind === "untracked"
                  ? path.join(...segs) + ".txt"
                  : path.join("ignored-dir", `${segs[0]!}.secret`);
            const polluteScript = path.join(tmp, "pollute.mjs");
            fs.writeFileSync(
              polluteScript,
              `import fs from "node:fs"; import path from "node:path"; const p = path.join(process.env.REVIEW_PROBE_REPO, ${JSON.stringify(targetRel)}); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, "dirty\\n");`,
            );
            const polRes = probe(["--repo", repo2, "--out", out, "--deps-from", deps, "--run", polluteScript]);
            expect(polRes.status).toBe(3);
            expect(polRes.stderr).toContain("GUARDRAIL VIOLATION");
          } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 5 },
    );
  }, 30_000);
});
