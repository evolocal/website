import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { COMMUNITY_LOAD_FAILED, resolveCommunityErrorMessage } from "@/components/site/use-benchmark-data";
import type { PhrasingContent } from "@/components/ui/markdown-ast";
import { parseInline } from "@/components/ui/markdown-inline";
import { parseMarkdown } from "@/components/ui/markdown-parse";
import { formatDateTime, formatFullDate, formatIsoDate, formatRelativeTime, formatShortDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { resolveActiveHtmlLang } from "@/lib/i18n/context";
import { detectLocaleFromPathname, localizePath, stripLocalePrefix } from "@/lib/i18n/routing";
import { paramPositiveInt } from "@/lib/params";
import { mergeTailwindClasses } from "@/lib/tw-merge";
import { parseBlogPostSource } from "@/modules/blog/parse";
import { renderBlogRssXml } from "@/modules/blog/rss";
import { mergeGalleryCursorPage, type GalleryCursor, type GalleryState } from "@/modules/community/gallery-paging";
import { clampPage, compactPagination, pageRange, pagination, parseFeedFilters, parsePositiveId, parseStrictPositiveInt, parseToolFilters, totalPages } from "@/modules/content/filters";
import { extractHeadings } from "@/modules/content/markdown";
import { escapeXml, renderRssXml } from "@/modules/content/rss";
import type { LoadedSeedBundle } from "@/modules/content/seed-runner";
import { renderSeedApplySql, renderSeedPreviewSql } from "@/modules/content/seed-sql";
import { getToolEnOverlay, getToolEnglishSearchFields, listToolEnOverlaySlugs, localizeToolDetail, localizeToolListItem } from "@/modules/i18n/catalog";
import { toSearchField } from "@/modules/search/tokenize";
import { searchParamsToRecord } from "@/modules/static/client-loader";
import { queryStaticTools } from "@/modules/static/client-query";
import { renderStaticSitemapXml } from "@/modules/static/export-data";
import type { StaticToolRecord } from "@/modules/static/types";

const PROTO_KEYS = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString"] as const;
const arbLocale: fc.Arbitrary<Locale> = fc.constantFrom("en", "zh");
const arbValidDate = fc.date({ min: new Date("2000-01-01T00:00:00Z"), max: new Date("2035-01-01T00:00:00Z"), noInvalidDate: true });
const arbSlug = fc.stringMatching(/^[a-z][a-z0-9]{0,6}(?:-[a-z0-9]{1,6}){0,2}$/);
const arbWord = fc.stringMatching(/^[a-zA-Z0-9]{2,10}$/);

function makeStaticTool(slug: string, idx: number): StaticToolRecord {
  return {
    slug, name: `Tool ${idx}`, tagline: `Tagline ${idx}`, category: "inference",
    platforms: ["macos", "linux"], license: "MIT", isOpenSource: true, pricing: "open",
    hardware: "cpu", stars: idx * 10, featured: idx === 0, verifiedAt: "2026-01-01T00:00:00.000Z",
    searchTitle: `tool ${idx} ${slug}`, searchBody: `local inference engine ${idx}`,
  };
}

function makeSeedTool(overrides: Partial<LoadedSeedBundle["tools"][number]> = {}): LoadedSeedBundle["tools"][number] {
  return {
    slug: "demo-tool", name: "Demo Tool", tagline: "Local runner", summary: "Local inference runner summary.",
    bestFor: "Developers", highlights: ["Fast", "Offline"], category: "inference", platforms: ["macos"],
    license: "MIT", isOpenSource: true, pricing: "open", hardware: "cpu", hardwareNote: null,
    websiteUrl: "https://example.com", repoUrl: null, repoFullName: null, docsUrl: null, featured: false,
    published: true, verifiedAt: new Date("2026-01-01T00:00:00Z"), searchTitle: "demo", searchBody: "local",
    ...overrides,
  };
}

function collectNodes(nodes: readonly PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (const node of nodes) {
    out.push(node);
    if ("children" in node && Array.isArray(node.children)) out.push(...collectNodes(node.children));
  }
  return out;
}

describe("WEB-92-16: web_format_params_routing_prototype_static_query_and_sitemap", () => {
  it("returns empty string without throwing on invalid Date across all format helpers", async () => {
    await fc.assert(fc.property(arbLocale, arbValidDate, (locale, validDate) => {
      const bad = new Date(Number.NaN);
      expect(formatShortDate(bad, locale)).toBe("");
      expect(formatFullDate(bad, locale)).toBe("");
      expect(formatDateTime(bad, locale)).toBe("");
      expect(formatRelativeTime(bad, validDate, locale)).toBe("");
      expect(formatIsoDate(bad)).toBe("");
      expect(formatRelativeTime(validDate, bad, locale)).toBe(formatFullDate(validDate, locale));
      expect(formatShortDate(validDate, locale).length).toBeGreaterThan(0);
      expect(formatFullDate(validDate, locale).length).toBeGreaterThan(0);
      expect(formatDateTime(validDate, locale).length).toBeGreaterThan(0);
      expect(formatIsoDate(validDate)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }), { numRuns: 100 });
  });

  it("enforces strict positive decimal int parsing and safe idempotent i18n routing", async () => {
    const arbNonDecimal = fc.oneof(
      fc.constantFrom("0", "-1", "-42", "1.5", "1e3", "2E2", "0x10", "0b10", "0o10", "+5", "NaN", "Infinity", "", "9007199254740993"),
      fc.integer({ min: 1, max: 99 }).map((n) => `${n}e2`),
      fc.integer({ min: 1, max: 255 }).map((n) => `0x${n.toString(16)}`),
    );
    await fc.assert(fc.property(fc.integer({ min: 1, max: 1_000_000 }), arbNonDecimal, (n, bad) => {
      expect(paramPositiveInt(String(n))).toBe(n);
      expect(paramPositiveInt(`  ${n}  `)).toBe(n);
      expect(paramPositiveInt([String(n), bad])).toBe(n);
      expect(paramPositiveInt(bad)).toBeUndefined();
    }), { numRuns: 150 });

    const arbSuffix = fc.oneof(
      fc.constant(""),
      arbWord.map((k) => `?${k}=1`),
      arbWord.map((h) => `#${h}`),
      fc.tuple(arbWord, arbWord).map(([k, h]) => `?${k}=1#${h}`),
    );
    await fc.assert(fc.property(arbSlug, arbSuffix, fc.integer({ min: 1, max: 4 }), arbLocale, (seg, suffix, repeats, locale) => {
      expect(detectLocaleFromPathname(`/zh${suffix}`)).toBe("zh");
      expect(detectLocaleFromPathname(`/zh/${seg}${suffix}`)).toBe("zh");
      expect(detectLocaleFromPathname(`/${seg}${suffix}`)).toBe("en");
      expect(detectLocaleFromPathname(`/zh-${seg}${suffix}`)).toBe("en");

      const stripped = stripLocalePrefix(`${"/zh".repeat(repeats)}/${seg}`);
      expect(stripped).toEqual({ locale: "zh", pathname: `/${seg}` });
      expect(stripLocalePrefix(stripped.pathname)).toEqual({ locale: "en", pathname: `/${seg}` });

      const protocolRel = `//${seg}.example.com/${seg}${suffix}`;
      const backslashRel = `/\\${seg}.example.com${suffix}`;
      expect(localizePath(protocolRel, locale)).toBe(protocolRel);
      expect(localizePath(backslashRel, locale)).toBe(backslashRel);

      const once = localizePath(`/tools/${seg}${suffix}`, locale);
      expect(localizePath(once, locale)).toBe(once);
    }), { numRuns: 150 });
  });

  it("guards prototype keys, clamps static tool queries, and omits invalid sitemap dates", async () => {
    await fc.assert(fc.property(fc.constantFrom(...PROTO_KEYS), arbWord, arbWord, (protoKey, val1, val2) => {
      expect(getToolEnOverlay(protoKey)).toBeNull();
      const params = new URLSearchParams();
      params.append(protoKey, val1);
      params.append(protoKey, val2);
      params.append("q", val2);
      const rec = searchParamsToRecord(params);
      expect(Object.getPrototypeOf(rec)).toBeNull();
      expect(Object.hasOwn(rec, protoKey)).toBe(true);
      expect(rec[protoKey]).toBe(val1);
      expect(rec.q).toBe(val2);
    }), { numRuns: 100 });

    const tools = Array.from({ length: 7 }, (_, i) => makeStaticTool(`tool-${i}`, i));
    const arbBadQuery = fc.constantFrom("---", "!!!", "...", "@@@", " / ", "()", "   ---   ");
    const arbBadPage = fc.oneof(
      fc.constantFrom(0, -1, -50, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
      fc.integer({ min: 10, max: 1000 }),
    );
    await fc.assert(fc.property(arbBadQuery, arbBadPage, fc.integer({ min: 1, max: 5 }), (badQ, badPage, pageSize) => {
      const emptyRes = queryStaticTools(tools, { q: badQ, sort: "recommended", page: 1 }, pageSize);
      expect(emptyRes.total).toBe(0);
      expect(emptyRes.items).toEqual([]);

      const clampedRes = queryStaticTools(tools, { q: "", sort: "recommended", page: badPage }, pageSize);
      const normPage = Number.isFinite(badPage) ? Math.max(1, Math.trunc(badPage)) : 1;
      const expectedPage = Math.min(normPage, Math.max(1, Math.ceil(tools.length / pageSize)));
      expect(clampedRes.total).toBe(tools.length);
      expect(clampedRes.items.length).toBeGreaterThan(0);
      expect(clampedRes.items.length).toBeLessThanOrEqual(pageSize);
      expect(clampedRes.page).toBe(expectedPage);
    }), { numRuns: 100 });

    await fc.assert(fc.property(arbSlug, arbSlug, arbValidDate, (toolSlug, postSlug, validDate) => {
      const xmlBad = renderStaticSitemapXml(
        { tools: [{ slug: toolSlug, updatedAt: new Date(Number.NaN) }], posts: [{ slug: postSlug, updatedAt: new Date(Number.NaN) }] },
        "https://evolocal.ai",
      );
      expect(xmlBad).toContain(`<loc>https://evolocal.ai/tools/${toolSlug}</loc>`);
      expect(xmlBad).toContain(`<loc>https://evolocal.ai/blog/${postSlug}</loc>`);
      expect(xmlBad).not.toContain("<lastmod>");
      const xmlOk = renderStaticSitemapXml({ tools: [{ slug: toolSlug, updatedAt: validDate }] }, "https://evolocal.ai");
      expect(xmlOk).toContain(`<lastmod>${validDate.toISOString()}</lastmod>`);
    }), { numRuns: 80 });
  });
});

describe("WEB-95-02: html_lang_max_depth_en_overlay_name_docs_and_community_error", () => {
  it("resolves active html lang by maximum depth invariant to iteration order", async () => {
    expect(resolveActiveHtmlLang([])).toBeNull();
    await fc.assert(fc.property(
      fc.uniqueArray(fc.integer({ min: 0, max: 50 }), { minLength: 1, maxLength: 12 }),
      fc.array(arbLocale, { minLength: 12, maxLength: 12 }),
      (depths, locales) => {
        const entries = depths.map((depth, idx) => ({ depth, locale: locales[idx]! }));
        const deepest = entries.reduce((a, b) => (b.depth > a.depth ? b : a));
        const expected = deepest.locale === "zh" ? "zh-CN" : "en";
        expect(resolveActiveHtmlLang(entries)).toBe(expected);
        expect(resolveActiveHtmlLang([...entries].reverse())).toBe(expected);
        expect(resolveActiveHtmlLang([...entries.slice(1), entries[0]!])).toBe(expected);
      },
    ), { numRuns: 150 });
  });

  it("applies EN overlay name and docsUrl on en locale and indexes overlay name in searchTitle", async () => {
    const allSlugs = listToolEnOverlaySlugs();
    const nameSlugs = allSlugs.filter((slug) => getToolEnOverlay(slug)?.name !== undefined);
    const docsSlugs = allSlugs.filter((slug) => getToolEnOverlay(slug)?.docsUrl !== undefined);
    expect(nameSlugs.length).toBeGreaterThan(0);
    expect(docsSlugs.length).toBeGreaterThan(0);

    await fc.assert(fc.property(fc.constantFrom(...nameSlugs), fc.constantFrom(...docsSlugs), arbWord, arbWord, (nSlug, dSlug, rawName, lic) => {
      const nOv = getToolEnOverlay(nSlug)!;
      const dOv = getToolEnOverlay(dSlug)!;
      const listItem = { slug: nSlug, name: rawName, tagline: "中文简介", license: lic };
      expect(localizeToolListItem(listItem, "zh")).toBe(listItem);
      expect(localizeToolListItem(listItem, "en")).toMatchObject({ name: nOv.name, tagline: nOv.tagline });

      const detail = {
        slug: dSlug, name: rawName, tagline: "中文简介", summary: "中文摘要", bestFor: "本地用户",
        highlights: ["亮点"], hardwareNote: "默认硬件", license: lic, docsUrl: "https://example.com/zh-docs",
      };
      expect(localizeToolDetail(detail, "zh")).toBe(detail);
      expect(localizeToolDetail(detail, "en")).toMatchObject({ docsUrl: dOv.docsUrl, summary: dOv.summary });
      expect(localizeToolDetail({ ...detail, slug: nSlug }, "en").name).toBe(nOv.name);
      expect(getToolEnglishSearchFields(nSlug, rawName).searchTitle).toBe(toSearchField(rawName, nOv.name ?? "", nOv.tagline));
    }), { numRuns: 100 });
  });

  it("maps empty or sentinel community errors to fallback while preserving custom error strings", async () => {
    await fc.assert(fc.property(
      fc.string({ maxLength: 60 }),
      fc.string({ minLength: 1, maxLength: 60 }).filter((s) => s !== COMMUNITY_LOAD_FAILED),
      (fallback, customError) => {
        expect(resolveCommunityErrorMessage(null, fallback)).toBe(fallback);
        expect(resolveCommunityErrorMessage("", fallback)).toBe(fallback);
        expect(resolveCommunityErrorMessage(COMMUNITY_LOAD_FAILED, fallback)).toBe(fallback);
        expect(resolveCommunityErrorMessage(customError, fallback)).toBe(customError);
      },
    ), { numRuns: 150 });
  });
});

describe("WEB-92-17: blog_parse_xml_rss_headings_and_seed_sql_hardening", () => {
  it("throws on duplicate front-matter keys and preserves commas in quoted YAML inline lists", async () => {
    const validBody = "Local AI benchmark analysis and quantization guide. ".repeat(4);
    await fc.assert(fc.property(
      arbSlug, fc.constantFrom("title", "summary", "author", "date", "draft"), arbWord, arbWord, arbWord, arbWord,
      (slug, dupKey, a, b, c, d) => {
        const base = [
          `title: "Guide ${a}"`,
          `summary: "Detailed local inference benchmark guide for ${b}"`,
          `author: "Author ${c}"`,
          "date: 2026-01-15",
          "draft: false",
          `tags: ['${a}, ${b}', '${c}, ${d}']`,
        ];
        expect(parseBlogPostSource(`---\n${base.join("\n")}\n---\n${validBody}`, slug).tags).toEqual([`${a}, ${b}`, `${c}, ${d}`]);
        const dupVal = dupKey === "draft" ? "true" : dupKey === "date" ? "2026-02-01" : `"Dup ${d} long text"`;
        expect(() => parseBlogPostSource(`---\n${base.join("\n")}\n${dupKey}: ${dupVal}\n---\n${validBody}`, slug)).toThrow();
      },
    ), { numRuns: 100 });
  });

  it("strips XML 1.0 illegal characters and omits pubDate for invalid RSS dates", async () => {
    const illegalChars = ["\u0000", "\u0001", "\u0007", "\u0008", "\u000B", "\u000C", "\u000E", "\u001F", "\uFFFE", "\uFFFF"];
    const arbPayload = fc
      .array(fc.oneof(fc.constantFrom(...illegalChars, "&", "<", ">", '"', "'", "\t", "\n", "\r"), arbWord), { minLength: 1, maxLength: 20 })
      .map((parts) => parts.join(""));
    await fc.assert(fc.property(arbPayload, (raw) => {
      const escaped = escapeXml(raw);
      expect(escaped).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/);
      expect(escaped).not.toMatch(/[<>"']/);
      expect(escaped.replace(/&(?:amp|lt|gt|quot|apos);/g, "")).not.toContain("&");
    }), { numRuns: 150 });

    const arbBadDate = fc.constantFrom<Date | string>(new Date(Number.NaN), "not-a-date", "2026-99-99");
    await fc.assert(fc.property(arbSlug, arbWord, arbBadDate, arbValidDate, arbLocale, (slug, title, badDate, okDate, locale) => {
      const item = {
        url: `https://example.com/${slug}`, title, titleZh: title,
        excerpt: `Ex ${title}`, summaryZh: `摘要 ${title}`, publishedAt: badDate, sourceName: "GitHub",
      };
      const feedBad = renderRssXml([item], "https://evolocal.ai", locale);
      expect(feedBad).not.toContain("<pubDate>");
      expect(feedBad).not.toContain("Invalid Date");
      expect(renderRssXml([{ ...item, publishedAt: okDate }], "https://evolocal.ai", locale)).toContain("<pubDate>");

      const post = { slug, title, summary: `Summary ${title}`, author: "Lab", tags: ["local"], publishedAt: badDate };
      const blogBad = renderBlogRssXml([post], "https://evolocal.ai", locale);
      expect(blogBad).not.toContain("<pubDate>");
      expect(blogBad).not.toContain("Invalid Date");
      expect(renderBlogRssXml([{ ...post, publishedAt: okDate }], "https://evolocal.ai", locale)).toContain("<pubDate>");
    }), { numRuns: 80 });
  });

  it("ignores headings inside fenced code blocks while extracting outer headings", async () => {
    const arbFence = fc.tuple(fc.constantFrom("`", "~"), fc.integer({ min: 3, max: 5 }), fc.constantFrom("", "md", "ts"));
    await fc.assert(fc.property(
      fc.array(fc.tuple(fc.constantFrom(2 as const, 3 as const), arbWord), { minLength: 1, maxLength: 5 }),
      fc.array(fc.tuple(arbFence, fc.constantFrom("##", "###"), arbWord), { minLength: 1, maxLength: 4 }),
      (outer, fenced) => {
        const lines: string[] = [];
        for (let i = 0; i < Math.max(outer.length, fenced.length); i += 1) {
          if (i < outer.length) lines.push(`${"#".repeat(outer[i]![0])} ${outer[i]![1]}`);
          if (i < fenced.length) {
            const [[ch, len, info], hashes, fake] = fenced[i]!;
            const marker = ch.repeat(len);
            lines.push(`${marker}${info}`, `${hashes} fake-${fake}`, marker);
          }
        }
        expect(extractHeadings(lines.join("\n"))).toEqual(outer.map(([level, text], idx) => ({ level, text, id: `h-${idx + 1}` })));
      },
    ), { numRuns: 120 });
  });

  it("rejects NUL bytes in seed SQL and renders valid SQL for empty tools bundles", async () => {
    await fc.assert(fc.property(arbWord, arbWord, fc.boolean(), fc.boolean(), (prefix, suffix, update, prune) => {
      const withNul = `${prefix}\u0000${suffix}`;
      const badSlug: LoadedSeedBundle = { sources: [], tools: [makeSeedTool({ slug: withNul })] };
      const badJsonb: LoadedSeedBundle = { sources: [], tools: [makeSeedTool({ highlights: [withNul] })] };
      expect(() => renderSeedPreviewSql(badSlug, { prune: false })).toThrow();
      expect(() => renderSeedApplySql(badSlug, { update, prune: false })).toThrow();
      expect(() => renderSeedApplySql(badJsonb, { update, prune: false })).toThrow();

      const empty: LoadedSeedBundle = { sources: [], tools: [] };
      const preview = renderSeedPreviewSql(empty, { prune });
      expect(preview).toContain("SELECT NULL::text WHERE FALSE");
      expect(preview).not.toContain("VALUES");

      const apply = renderSeedApplySql(empty, { update, prune: false });
      expect(apply).toContain("BEGIN;");
      expect(apply).toContain("COMMIT;");
      expect(apply).not.toContain('INSERT INTO "tools"');
      expect(() => renderSeedApplySql(empty, { update, prune: true })).toThrow();
    }), { numRuns: 80 });
  });
});

describe("WEB-101-01: markdown_autolink_tilde_ol_start_and_tailwind_merge", () => {
  it("isolates CJK/underscore email boundaries, supports single/double tilde and ol start=0, and never throws", async () => {
    const emptyDefs = new Map();
    const arbLocal = fc.stringMatching(/^[a-z][a-z0-9]{1,8}$/);
    const arbDomain = fc.tuple(arbLocal, fc.constantFrom("com", "org", "ai")).map(([d, t]) => `${d}.${t}`);
    const arbCjkPunct = fc.constantFrom("：", "，", "。", "（", "）", "、", "；", "！", "？");

    await fc.assert(fc.property(arbCjkPunct, arbCjkPunct, arbLocal, arbLocal, arbDomain, (lp, rp, prefix, user, domain) => {
      const email = `${user}@${domain}`;
      const bounded = collectNodes(parseInline(`${lp}${email}${rp}`, emptyDefs));
      expect(bounded.filter((n) => n.type === "link" && n.url === `mailto:${email}`).length).toBe(1);
      expect(collectNodes(parseInline(`中文${prefix}_${user}@${domain}，`, emptyDefs)).filter((n) => n.type === "link")).toEqual([]);
      const italic = collectNodes(parseInline(` _${email}_ `, emptyDefs));
      expect(italic.some((n) => n.type === "emphasis") && italic.some((n) => n.type === "link" && n.url === `mailto:${email}`)).toBe(true);
    }), { numRuns: 150 });

    await fc.assert(fc.property(arbWord, fc.constantFrom("~", "~~"), fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 50 })), (body, tilde, start) => {
      expect(collectNodes(parseInline(`${tilde}${body}${tilde}`, emptyDefs)).filter((n) => n.type === "delete").length).toBe(1);
      expect(collectNodes(parseInline(`~${body}~~`, emptyDefs)).filter((n) => n.type === "delete")).toEqual([]);
      const list = parseMarkdown(`${start}. first ${body}\n${start + 1}. second ${body}`).children[0];
      expect(list?.type).toBe("list");
      if (list?.type === "list") expect({ ordered: list.ordered, start: list.start }).toEqual({ ordered: true, start });
    }), { numRuns: 120 });

    await fc.assert(fc.property(fc.string({ maxLength: 150 }), (raw) => {
      expect(parseMarkdown(raw).type).toBe("root");
      expect(Array.isArray(parseInline(raw, emptyDefs))).toBe(true);
    }), { numRuns: 100 });
  });

  it("merges Tailwind classes idempotently and preserves orthogonal font, bg, and flex groups", async () => {
    const arbFontFam = fc.constantFrom("font-sans", "font-serif", "font-mono");
    const arbFontW = fc.constantFrom("font-normal", "font-medium", "font-semibold", "font-bold", "font-[600]");
    const arbBgCol = fc.constantFrom("bg-ink", "bg-seal/50", "bg-[#123456]");
    const arbBgImg = fc.constantFrom("bg-[url(/a.png)]", "bg-linear-to-r", "bg-radial");
    const arbFlexDir = fc.constantFrom("flex-row", "flex-col", "flex-col-reverse");
    const arbFlexWrap = fc.constantFrom("flex-wrap", "flex-nowrap");
    const arbFlexShort = fc.constantFrom("flex-1", "flex-auto", "flex-none");
    const arbPool = fc.oneof(
      arbFontFam, arbFontW, arbBgCol, arbBgImg, arbFlexDir, arbFlexWrap, arbFlexShort,
      fc.constantFrom("flex", "inline-flex", "p-2", "px-4", "shrink-0", "hover:p-2", "hover:p-4"),
    );

    await fc.assert(fc.property(fc.array(arbPool, { minLength: 0, maxLength: 16 }), (tokens) => {
      const merged = mergeTailwindClasses(tokens.join(" "));
      expect(mergeTailwindClasses(merged)).toBe(merged);
    }), { numRuns: 200 });

    await fc.assert(fc.property(
      arbFontFam, arbFontFam, arbFontW, arbFontW, arbBgCol, arbBgImg, arbFlexDir, arbFlexWrap, arbFlexShort,
      (f1, f2, w1, w2, bgCol, bgImg, fDir, fWrap, fShort) => {
        expect(mergeTailwindClasses(`${f1} ${w1} ${f2} ${w2}`).split(" ")).toEqual([f2, w2]);
        expect(mergeTailwindClasses(`${bgCol} ${bgImg}`).split(" ")).toEqual([bgCol, bgImg]);
        expect(mergeTailwindClasses(`flex ${fDir} ${fWrap} ${fShort}`).split(" ")).toEqual(["flex", fDir, fWrap, fShort]);
        expect(mergeTailwindClasses(`shrink-0 ${fShort}`)).toBe(fShort);
      },
    ), { numRuns: 150 });
  });
});

describe("WEB-106-01: strict_filter_ids_pagination_bounds_and_gallery_cursor_merge", () => {
  it("enforces strict positive decimal ID and page parsing in filters", async () => {
    const arbBadStr = fc.constantFrom("0", "-1", "1.5", "1e2", "1E3", "0x10", "0b10", "0o10", "01", "02", "+5", "", "NaN", "Infinity", "true", "false");
    await fc.assert(fc.property(fc.integer({ min: 1, max: 5000 }), arbBadStr, (valid, bad) => {
      expect(parseFeedFilters({ source: String(valid), page: String(valid) })).toMatchObject({ source: valid, page: valid });
      expect(parseToolFilters({ page: String(valid) }).page).toBe(valid);
      expect(parseFeedFilters({ source: bad, page: bad })).toMatchObject({ source: undefined, page: 1 });
      expect(parseToolFilters({ page: bad }).page).toBe(1);
    }), { numRuns: 150 });
    await fc.assert(fc.property(fc.integer({ min: 1, max: 5000 }), arbBadStr, (valid, bad) => {
      expect(parsePositiveId(bad)).toBeUndefined();
      expect(parseStrictPositiveInt(bad)).toBeUndefined();
      expect(parsePositiveId(true)).toBeUndefined();
      expect(parsePositiveId(false)).toBeUndefined();
      expect(parseStrictPositiveInt(valid + 50, 50)).toBe(50);
    }), { numRuns: 150 });
  });

  it("clamps pages and ranges and produces bounded gap-safe full and compact pagination", async () => {
    const arbAnyPage = fc.oneof(
      fc.integer({ min: -100, max: 1000 }),
      fc.double({ min: -50, max: 500 }),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    await fc.assert(fc.property(arbAnyPage, fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 1, max: 100 }), (page, total, size) => {
      const pages = totalPages(total, size);
      const clamped = clampPage(page, total, size);
      expect(Number.isInteger(clamped) && clamped >= 1 && clamped <= pages).toBe(true);
      const range = pageRange(page, size, total);
      expect(range.page).toBe(clamped);
      expect(range.totalPages).toBe(pages);
      if (total === 0) expect(range).toEqual({ start: 0, end: 0, total: 0, page: 1, totalPages: 1 });
      else expect(range.start >= 1 && range.end >= range.start && range.end <= total && range.end - range.start + 1 <= size).toBe(true);
    }), { numRuns: 200 });

    await fc.assert(fc.property(fc.integer({ min: -20, max: 300 }), fc.integer({ min: 0, max: 300 }), (cur, count) => {
      for (const [items, maxLen] of [[pagination(cur, count), 7], [compactPagination(cur, count), 5]] as const) {
        if (count <= 1) { expect(items).toEqual([]); continue; }
        expect(items.length).toBeLessThanOrEqual(maxLen);
        expect(items[0]).toBe(1);
        expect(items[items.length - 1]).toBe(count);
        expect(items).toContain(Math.min(Math.max(1, cur), count));
        let prevNum = 0;
        for (let i = 0; i < items.length; i += 1) {
          const entry = items[i]!;
          if (entry === "gap") {
            expect(items[i - 1]).not.toBe("gap");
            expect(items[i + 1]).not.toBe("gap");
            expect((items[i + 1] as number) - (items[i - 1] as number)).toBeGreaterThan(1);
          } else {
            expect(entry).toBeGreaterThan(prevNum);
            expect(entry).toBeLessThanOrEqual(count);
            prevNum = entry;
          }
        }
      }
    }), { numRuns: 200 });
  });

  it("deduplicates cursor gallery pages, preserves snapshotBefore, advances cursor, and tracks done", async () => {
    type Row = { id: number; caseId: string; verifiedAt: string };
    const keyOf = (r: Row) => `${r.id}:${r.caseId}`;
    const cursorOf = (r: Row): GalleryCursor => ({ verifiedAt: r.verifiedAt, submissionId: r.id, caseId: r.caseId });
    const arbPage = fc.record({
      rows: fc.array(
        fc.record({ id: fc.integer({ min: 1, max: 12 }), caseId: fc.constantFrom("a", "b", "c"), verifiedAt: fc.constantFrom("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z") }),
        { minLength: 0, maxLength: 8 },
      ),
      total: fc.option(fc.integer({ min: 0, max: 20 }), { nil: null }),
      snapshotBefore: fc.option(fc.constantFrom("2026-01-03T00:00:00Z", "2026-01-04T00:00:00Z"), { nil: null }),
    });
    await fc.assert(fc.property(fc.integer({ min: 1, max: 6 }), fc.array(arbPage, { minLength: 1, maxLength: 5 }), (pageSize, pages) => {
      let state: GalleryState<Row> = { rows: [], total: null, done: false, cursor: null, snapshotBefore: null };
      for (const page of pages) {
        const prev = state;
        const { next, addedCount } = mergeGalleryCursorPage(prev, page, pageSize, keyOf, cursorOf);
        expect(new Set(next.rows.map(keyOf)).size).toBe(next.rows.length);
        expect(addedCount).toBe(next.rows.length - prev.rows.length);
        expect(next.snapshotBefore).toBe(prev.snapshotBefore ?? page.snapshotBefore);
        const lastRow = page.rows.at(-1);
        expect(next.cursor).toEqual(lastRow ? cursorOf(lastRow) : prev.cursor ?? null);
        const effTotal = page.total ?? prev.total;
        const expDone = page.rows.length === 0 || page.rows.length < pageSize || (effTotal !== null && next.rows.length >= effTotal);
        expect(next.done).toBe(expDone);
        expect(next.total).toBe(expDone ? next.rows.length : effTotal);
        state = next;
      }
    }), { numRuns: 150 });
  });
});
