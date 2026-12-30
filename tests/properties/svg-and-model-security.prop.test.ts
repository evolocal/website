import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  hasSecurityOverrideFlag, matchBlockedModelAdvisory, normalizeSecurityRepoRef, parseModelSecurityPolicy,
} from "@/modules/community/model-security";
import { svgDataUri } from "@/modules/community/svg-thumb";
import { isAcceptableSvg as isAcceptableSvgWeb } from "@/modules/community/svg-validate";
import {
  getCachedSecuritySnapshot, hasSecurityOverride, matchBlockedSubmission, normalizeEdgeRepoRef,
  parseEdgeSecurityBundle, resetSecurityPolicyCacheForTests,
} from "../../supabase/functions/inferyard-submit/security";
import { isAcceptableSvg as isAcceptableSvgEdge } from "../../supabase/functions/inferyard-submit/svg";

const FORBIDDEN_TAGS = [
  "script", "foreignobject", "iframe", "object", "embed", "applet", "base", "meta",
  "link", "set", "handler", "listener", "frame", "frameset", "portal",
] as const;

const URL_BEARING_ATTRS = [
  "href", "xlink:href", "src", "action", "formaction", "from", "to", "by",
  "values", "data", "poster", "background", "codebase", "cite", "ping",
] as const;

const FORBIDDEN_ANIMATE_TARGETS = [
  "href", "xlink:href", "src", "srcdoc", "action", "formaction", "style", "data",
  "codebase", "background", "poster", "cite", "ping", "attributename", "begin",
  "end", "from", "to", "by", "values", "onload", "onbegin", "&#111;nload",
] as const;

const arbIdent = fc.stringMatching(/^[a-z][a-z0-9_-]{1,10}$/);
const arbPrefixOpt = fc.oneof(fc.constant(""), arbIdent.map((p) => `${p}:`));
const arbHexColor = fc.stringMatching(/^#[0-9a-f]{6}$/);
const arbRevHex = fc.stringMatching(/^[0-9a-f]{40}$/);

function applyRandomCase(word: string, flags: readonly boolean[]): string {
  let out = "";
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i]!;
    out += flags[i % flags.length] ? ch.toUpperCase() : ch.toLowerCase();
  }
  return out;
}

const arbMixedCaseWord = (word: string) =>
  fc.array(fc.boolean(), { minLength: Math.max(1, word.length), maxLength: Math.max(1, word.length) })
    .map((flags) => applyRandomCase(word, flags));

function expectSvgParity(svg: string, expected: boolean, label?: string): void {
  expect(isAcceptableSvgWeb(svg), label ? `web:${label}` : undefined).toBe(expected);
  expect(isAcceptableSvgEdge(svg), label ? `edge:${label}` : undefined).toBe(expected);
}

describe("WEB-92-01: svg_validator_parity_and_data_uri_root_injection", () => {
  const arbForbiddenTag = fc
    .tuple(fc.constantFrom(...FORBIDDEN_TAGS), arbPrefixOpt, fc.array(fc.boolean(), { minLength: 13, maxLength: 13 }))
    .map(([tag, ns, flags]) => `${ns}${applyRandomCase(tag, flags)}`);

  const arbEventAttr = fc.oneof(
    fc.tuple(fc.stringMatching(/^on[a-z]{2,8}$/), arbPrefixOpt, fc.array(fc.boolean(), { minLength: 10, maxLength: 10 }))
      .map(([name, ns, flags]) => `${ns}${applyRandomCase(name, flags)}`),
    fc.tuple(arbPrefixOpt, arbMixedCaseWord("srcdoc")).map(([ns, name]) => `${ns}${name}`),
  );

  const arbDangerousScheme = fc.constantFrom(
    "javascript:", "vbscript:", "data:", "&#100;ata&colon;", "da&#x09;ta:", "vb&#x09;script:", "java&#x0a;script:",
  );

  const arbBypassVector = fc.oneof(
    fc.integer({ min: 0, max: 20 }).map((idx) => {
      const base = '<svg viewBox="0 0 10 10"><circle r="4"/></svg>';
      const pos = idx % base.length;
      return `${base.slice(0, pos)}\u0000${base.slice(pos)}`;
    }),
    arbIdent.chain((id) =>
      fc.constantFrom(
        `<div><svg id="${id}"/></div>`,
        `${id}<svg/>`,
        `<svg/>${id}`,
        `<svg></svg><div id="${id}"/>`,
        `<svg viewBox="0 0 10 10"><rect id="${id}"/>`,
        `<!-- <svg id="${id}"> -->`,
      ),
    ),
    arbIdent.chain((id) =>
      fc.constantFrom(
        `<svg><!--><rect id="${id}"/></svg>`,
        `<svg><!---><rect id="${id}"/></svg>`,
        `<svg><!-- ${id} --!><rect/> --></svg>`,
        `<svg><!-- ${id}</svg>`,
        `<?xml-stylesheet type="text/xsl" href="https://evil.example/${id}.xsl"?><svg/>`,
        `<?${id} payload?><svg/>`,
      ),
    ),
    fc.tuple(arbForbiddenTag, fc.boolean()).map(([tag, selfClose]) =>
      selfClose ? `<svg><${tag}/></svg>` : `<svg><${tag}>x</${tag}></svg>`,
    ),
    fc.tuple(arbEventAttr, fc.boolean(), arbIdent).map(([attr, valueless, id]) =>
      valueless ? `<svg><rect ${attr}/></svg>` : `<svg><rect ${attr}="${id}"/></svg>`,
    ),
    arbPrefixOpt.map((ns) => `<svg><g ${ns ? `xmlns:${ns.slice(0, -1)}` : "xmlns"}="http://www.w3.org/1999/xhtml"/></svg>`),
    fc.constantFrom(...FORBIDDEN_ANIMATE_TARGETS).map((target) => `<svg><animate attributeName="${target}" to="1"/></svg>`),
    fc.tuple(fc.constantFrom(...URL_BEARING_ATTRS), arbDangerousScheme, arbIdent)
      .map(([attr, scheme, payload]) => `<svg><use ${attr}="${scheme}${payload}"/></svg>`),
    arbIdent.chain((id) =>
      fc.constantFrom(
        `<svg><style>.${id} { background: url(\\64 ata:image/svg+xml,${id}); }</style></svg>`,
        `<svg><style>.${id} { background: url(java/*${id}*/script:alert(1)); }</style></svg>`,
        `<svg><style>@import url("https://evil.example/${id}.css");</style></svg>`,
        `<svg><style>.${id} { width: expression(${id}); }</style></svg>`,
        `<svg><style>.${id} { background-image: image-set("data:image/svg+xml,${id}" 1x); }</style></svg>`,
        `<svg><rect style="background: url(data:image/svg+xml,${id})"/></svg>`,
        `<svg><rect style="width: expression(${id})"/></svg>`,
        `<svg><rect fill="url(\\64 ata:image/svg+xml,${id})"/></svg>`,
      ),
    ),
    arbIdent.chain((id) =>
      fc.constantFrom(
        `<svg><style>.${id} { fill: red; }</svg>`,
        `<svg><style>.${id} { fill: red; }`,
        `<svg><rect x="${id}/></svg>`,
        `<svg><rect x="${id}"`,
        `<svg><g id="${id}"></g/></svg>`,
      ),
    ),
  );

  it("rejects all bypass vectors with 100% Web/Edge parity and accepts safe SVGs", async () => {
    await fc.assert(
      fc.property(arbBypassVector, (svg) => { expectSvgParity(svg, false, svg.slice(0, 80)); }),
      { numRuns: 240 },
    );

    await fc.assert(
      fc.property(fc.boolean(), arbIdent, arbHexColor, fc.integer({ min: 1, max: 100 }), (withDecl, id, color, r) => {
        const decl = withDecl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : "";
        const svg = `${decl}<!-- ${id} --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="${id}"/></defs><style>.c_${id} { fill: ${color}; stroke: url(#${id}); }</style><circle class="c_${id}" r="${r}"><animate attributeName="r" values="${r};${r + 2}" dur="1s"/></circle></svg>`;
        expectSvgParity(svg, true);
      }),
      { numRuns: 100 },
    );
  });

  it("injects namespaces on the real root element across comments, XML decls, and prefixed roots idempotently", async () => {
    await fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.oneof(fc.constant(null), arbIdent),
        fc.boolean(),
        fc.boolean(),
        arbIdent,
        (withDecl, withCommentSvg, prefix, usesXlink, preXmlns, id) => {
          const rootName = prefix ? `${prefix}:svg` : "svg";
          const xmlnsAttr = prefix ? `xmlns:${prefix}` : "xmlns";
          const decl = withDecl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : "";
          const comment = withCommentSvg ? `<!-- <svg id="fake-${id}"> -->\n` : "";
          const existingNs = preXmlns ? ` ${xmlnsAttr}="http://www.w3.org/2000/svg"` : "";
          const body = usesXlink ? `<use xlink:href="#${id}"/>` : `<circle id="${id}" r="5"/>`;
          const doc = `${decl}${comment}<${rootName}${existingNs} viewBox="0 0 24 24">${body}</${rootName}>`;

          const uri = svgDataUri(doc);
          expect(uri.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
          const decoded = decodeURIComponent(uri.slice("data:image/svg+xml;charset=utf-8,".length));

          if (withCommentSvg) expect(decoded.startsWith(`${decl}${comment}`)).toBe(true);
          const rootStart = decoded.indexOf(`<${rootName}`, decl.length + comment.length);
          expect(rootStart).toBe(decl.length + comment.length);
          const rootTag = decoded.slice(rootStart, decoded.indexOf(">", rootStart) + 1);
          expect(rootTag).toContain(`${xmlnsAttr}="http://www.w3.org/2000/svg"`);
          if (usesXlink) expect(rootTag).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
          expect(svgDataUri(decoded)).toBe(uri);
          expectSvgParity(decoded, true);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("WEB-109-02: svg_style_cdata_acceptance_and_breakout_rejection", () => {
  const arbSafeCssRule = fc
    .tuple(arbIdent, arbHexColor, arbIdent)
    .map(([cls, color, grad]) => `.${cls} { fill: ${color}; } g > path.${cls} { stroke: url(#${grad}); }`);

  const arbUnsafeCdataStyle = arbIdent.chain((id) =>
    fc.constantFrom(
      `<![CDATA[</style><script>${id}</script>]]>`,
      `<![CDATA[.${id} { fill: red; } < ${id}]]>`,
      `<![CDATA[.${id} { fill: red; }`,
      `a { background: url(java<![CDATA[script:alert(1)]]>); }`,
      `a { background: url(da<![CDATA[ta:image/svg+xml,${id}]]>); }`,
      `a { background: url(vb<![CDATA[script:${id}]]>); }`,
      `@imp<![CDATA[ort url("https://evil.example/${id}.css");]]>`,
      `a { width: expr<![CDATA[ession(${id})]]>; }`,
      `<![CDATA[a { background: url(javascript:alert(1)); }]]>`,
      `<![CDATA[a { background: url(data:image/svg+xml,${id}); }]]>`,
      `<![CDATA[a { background: url("vbscript:${id}"); }]]>`,
      `<![CDATA[@import url("https://evil.example/${id}.css");]]>`,
      `<![CDATA[a { width: expression(${id}); }]]>`,
      `<![CDATA[a { background: url(\\64 ata:image/svg+xml,${id}); }]]>`,
      `<![CDATA[a { background: url(java/*${id}*/script:alert(1)); }]]>`,
    ),
  );

  it("accepts safe <style><![CDATA[...]]></style> blocks with Web/Edge parity", async () => {
    await fc.assert(
      fc.property(fc.boolean(), fc.array(arbSafeCssRule, { minLength: 1, maxLength: 3 }), fc.boolean(), arbSafeCssRule, (withDecl, chunks, withPrefix, prefixRule) => {
        const decl = withDecl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : "";
        const cdataBlocks = chunks.map((rule) => `\n  <![CDATA[\n    ${rule}\n  ]]>\n`).join("");
        const svg = `${decl}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>${withPrefix ? `${prefixRule}\n` : ""}${cdataBlocks}</style><g><path d="M0 0 L10 10"/></g></svg>`;
        expectSvgParity(svg, true);
      }),
      { numRuns: 120 },
    );
  });

  it("rejects CDATA breakouts, unclosed CDATA, split schemes, and unsafe CSS in <style> with Web/Edge parity", async () => {
    await fc.assert(
      fc.property(arbUnsafeCdataStyle, (styleBody) => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg"><style>${styleBody}</style><rect width="10" height="10"/></svg>`;
        expectSvgParity(svg, false, styleBody.slice(0, 60));
      }),
      { numRuns: 150 },
    );
  });
});

describe("WEB-94-01: model_security_ref_parity_split_identity_and_overrides", () => {
  afterEach(() => {
    resetSecurityPolicyCacheForTests();
    vi.restoreAllMocks();
  });

  const arbRepoSeg = fc
    .stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{1,12}[A-Za-z0-9]$/)
    .filter((s) => !s.includes("--") && !s.includes("..") && !s.toLowerCase().endsWith(".git"));

  it("maintains Web and Edge repo-reference normalization parity across all canonical and invalid forms", async () => {
    const kinds = [
      "bare", "git", "tag", "query", "hf_scheme", "ms_scheme", "ms_scheme_models",
      "hf_url", "hf_co_blob", "hf_mirror", "ms_url", "models_cache", "ollama", "hf_hostless", "ms_hostless",
    ] as const;

    await fc.assert(
      fc.property(arbRepoSeg, arbRepoSeg, fc.constantFrom(...kinds), (owner, repo, kind) => {
        const expected = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
        const refByKind: Record<(typeof kinds)[number], string> = {
          bare: `${owner}/${repo}`,
          git: `${owner}/${repo}.git`,
          tag: `${owner}/${repo}:q4_k_m`,
          query: `${owner}/${repo}?download=true#top`,
          hf_scheme: `hf://${owner}/${repo}`,
          ms_scheme: `modelscope://${owner}/${repo}`,
          ms_scheme_models: `modelscope://models/${owner}/${repo}`,
          hf_url: `https://huggingface.co/${owner}/${repo}`,
          hf_co_blob: `https://hf.co/${owner}/${repo}/blob/main/model.gguf`,
          hf_mirror: `https://hf-mirror.com/${owner}/${repo}.git`,
          ms_url: `https://modelscope.cn/models/${owner}/${repo}`,
          models_cache: `models--${owner}--${repo}`,
          ollama: `ollama:${owner}/${repo}:q4`,
          hf_hostless: `huggingface.co/${owner}/${repo}/tree/main`,
          ms_hostless: `modelscope.cn/models/${owner}/${repo}`,
        };
        const raw = refByKind[kind];
        expect(normalizeSecurityRepoRef(raw)).toBe(expected);
        expect(normalizeEdgeRepoRef(raw)).toBe(expected);
      }),
      { numRuns: 180 },
    );

    await fc.assert(
      fc.property(
        fc.oneof(
          arbRepoSeg,
          fc.constantFrom("", "   ", "./repo", "../repo", "owner/..", "https://example.com/owner/repo", "models--a--b--c", "a/b/c", null, undefined),
        ),
        (invalid) => {
          expect(normalizeSecurityRepoRef(invalid)).toBeNull();
          expect(normalizeEdgeRepoRef(invalid)).toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });

  it("enforces split-identity blocking, lifecycle states, and revision scope parity across Web and Edge", async () => {
    await fc.assert(
      fc.property(
        arbRepoSeg, arbRepoSeg, arbRepoSeg, arbIdent,
        fc.constantFrom("active" as const, "revoked" as const, "superseded" as const),
        fc.constantFrom("block" as const, "warn" as const),
        arbRevHex, arbRevHex,
        (owner, otherOwner, repo, advSuffix, status, action, revA, revB) => {
          fc.pre(owner.toLowerCase() !== otherOwner.toLowerCase());
          fc.pre(revA !== revB);
          const advId = `EVO-SEC-${advSuffix}`;
          const shouldBlock = status === "active" && action === "block";

          const makeRawPolicy = (extra: Record<string, unknown>) => ({
            schema_version: 1,
            policy_version: "model-security-policy.v1",
            advisories: [{ id: advId, status, action, severity: action, repo: `${owner}/${repo}`, summary: "Malicious artifact.", ...extra }],
          });

          const rawRepoPolicy = makeRawPolicy({ scope: "repo" });
          const webPolicy = parseModelSecurityPolicy(rawRepoPolicy);
          const edgeBundle = parseEdgeSecurityBundle({ catalog: { models: [] }, security: rawRepoPolicy });

          const edgeTarget = (artifactId: string, modelSourceRef: string, modelTitle: string, modelPublisher: string) => ({
            artifact_id: artifactId, model_source_ref: modelSourceRef, model_title: modelTitle, model_publisher: modelPublisher,
            file_hashes: [], template_hashes: [], revisions: [], platforms: [],
          });

          const webSplit = matchBlockedModelAdvisory(webPolicy, { modelPublisher: owner.toUpperCase(), artifactId: repo.toUpperCase(), modelSourceRef: repo });
          const edgeSplit = matchBlockedSubmission(edgeBundle, edgeTarget(repo.toUpperCase(), repo, repo, owner.toUpperCase()));
          expect(webSplit?.id ?? null).toBe(shouldBlock ? advId : null);
          expect(edgeSplit?.id ?? null).toBe(shouldBlock ? advId : null);

          expect(matchBlockedModelAdvisory(webPolicy, { modelPublisher: otherOwner, artifactId: repo, modelSourceRef: repo })).toBeNull();
          expect(matchBlockedSubmission(edgeBundle, edgeTarget(repo, repo, repo, otherOwner))).toBeNull();

          const rawRevPolicy = makeRawPolicy({ scope: "revision", revision: revA });
          const webRevPolicy = parseModelSecurityPolicy(rawRevPolicy);
          const edgeRevBundle = parseEdgeSecurityBundle({ catalog: { models: [] }, security: rawRevPolicy });
          const matchRef = `https://huggingface.co/${owner}/${repo}/resolve/${revA}/model.gguf`;

          expect(matchBlockedModelAdvisory(webRevPolicy, { modelSourceRef: matchRef })?.id ?? null).toBe(shouldBlock ? advId : null);
          expect(matchBlockedSubmission(edgeRevBundle, edgeTarget(repo, matchRef, repo, owner))?.id ?? null).toBe(shouldBlock ? advId : null);

          for (const ref of [`https://huggingface.co/${owner}/${repo}/resolve/${revB}/model.gguf`, `${owner}/${repo}`, `https://huggingface.co/${otherOwner}/${repo}/resolve/${revA}/model.gguf`]) {
            expect(matchBlockedModelAdvisory(webRevPolicy, { modelSourceRef: ref })).toBeNull();
            expect(matchBlockedSubmission(edgeRevBundle, edgeTarget(repo, ref, repo, otherOwner))).toBeNull();
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it("matches override flag detection parity up to depth 5 and never caches malformed policies or leaks signed URLs", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 7 }),
        fc.constantFrom("root", "nested_override", "nested_security_override"),
        fc.constantFrom(true, false, "true", 1, null),
        fc.boolean(),
        (depth, shape, flagVal, useArray) => {
          let node: unknown =
            shape === "root" ? { security_override: flagVal }
              : shape === "nested_override" ? { security: { override: flagVal } }
                : { security: { security_override: flagVal } };
          for (let i = 0; i < depth; i += 1) node = useArray && i % 2 === 1 ? [node] : { wrap: node };
          const expected = flagVal === true && depth <= 5;
          expect(hasSecurityOverrideFlag(node)).toBe(expected);
          expect(hasSecurityOverride(node)).toBe(expected);
        },
      ),
      { numRuns: 150 },
    );

    const warns: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((line) => { warns.push(String(line)); });

    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9]{12,20}$/), fc.stringMatching(/^[A-Za-z0-9]{12,20}$/), async (sig, pathTok) => {
        resetSecurityPolicyCacheForTests();
        warns.length = 0;
        const secretUrl = `https://example.invalid/sk-proj-${pathTok}/bundle.json?X-Amz-Signature=${sig}`;
        const failed = await getCachedSecuritySnapshot({
          catalogBundleUrl: secretUrl,
          fetchImpl: (async (url: string | URL | Request) => { throw new TypeError(`fetch failed for ${String(url)}`); }) as unknown as typeof fetch,
        });
        expect(failed).toEqual({ ok: false, reason: "fetch_failed" });
        const joined = warns.join("\n");
        expect(joined).toContain("inferyard_submit_security_policy_fetch_failed");
        expect(joined).not.toContain(sig);
        expect(joined).not.toContain(`sk-proj-${pathTok}`);

        let calls = 0;
        const malUrl = `https://example.invalid/malformed-${sig}.json`;
        const malFetch = (async () => {
          calls += 1;
          return Response.json({ security: { schema_version: 1, policy_version: "v1", advisories: {} } });
        }) as unknown as typeof fetch;
        expect(await getCachedSecuritySnapshot({ catalogBundleUrl: malUrl, fetchImpl: malFetch })).toEqual({ ok: false, reason: "malformed" });
        expect(await getCachedSecuritySnapshot({ catalogBundleUrl: malUrl, fetchImpl: malFetch })).toEqual({ ok: false, reason: "malformed" });
        expect(calls).toBe(2);
      }),
      { numRuns: 30 },
    );
  });
});
