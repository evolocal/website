import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  formatDateTime,
  formatFullDate,
  formatIsoDate,
  formatRelativeTime,
  formatShortDate,
} from "@/lib/format";
import { htmlLang, ogLocale, rssLanguage } from "@/lib/i18n/config";
import { resolveRememberedLocaleRedirect } from "@/lib/i18n/preference";
import {
  buildLocaleAlternates,
  detectLocaleFromPathname,
  localizePath,
  stripLocalePrefix,
  switchLocalePath,
} from "@/lib/i18n/routing";
import { readAllBlogPosts } from "@/modules/blog/store";
import { seedToolsFileSchema } from "@/modules/content/seed-schema";
import {
  getToolEnOverlay,
  getToolEnglishSearchFields,
  listToolEnOverlaySlugs,
  localizeToolDetail,
  localizeToolListItem,
} from "@/modules/i18n/catalog";

const CJK_RE = /[\u4e00-\u9fff]/;

describe("i18n routing & config helpers", () => {
  it("maps default English unprefixed paths and /zh Chinese paths symmetrically", () => {
    expect(localizePath("/", "en")).toBe("/");
    expect(localizePath("/", "zh")).toBe("/zh");
    expect(localizePath("/directory", "en")).toBe("/directory");
    expect(localizePath("/directory", "zh")).toBe("/zh/directory");
    expect(localizePath("/zh/directory?category=agent#top", "en")).toBe("/directory?category=agent#top");
    expect(localizePath("/#inferyard", "zh")).toBe("/zh#inferyard");
    expect(localizePath("/feed.xml", "zh")).toBe("/zh/feed.xml");
    expect(localizePath("/blog/feed.xml", "zh")).toBe("/zh/blog/feed.xml");

    // Non-localized routes stay unprefixed
    expect(localizePath("/admin/feedback", "zh")).toBe("/admin/feedback");
    expect(localizePath("/auth/callback?next=/zh/me", "zh")).toBe("/auth/callback?next=/zh/me");
    expect(localizePath("/sitemap.xml", "zh")).toBe("/sitemap.xml");
    expect(localizePath("https://github.com/evolocal/inferyard", "zh")).toBe(
      "https://github.com/evolocal/inferyard",
    );
  });

  it("strips and switches locale prefixes while preserving search and hash", () => {
    expect(detectLocaleFromPathname("/")).toBe("en");
    expect(detectLocaleFromPathname("/zh")).toBe("zh");
    expect(detectLocaleFromPathname("/zh/benchmarks")).toBe("zh");

    expect(stripLocalePrefix("/zh")).toEqual({ locale: "zh", pathname: "/" });
    expect(stripLocalePrefix("/zh/tools/ollama")).toEqual({ locale: "zh", pathname: "/tools/ollama" });
    expect(stripLocalePrefix("/tools/ollama")).toEqual({ locale: "en", pathname: "/tools/ollama" });

    expect(switchLocalePath("/benchmarks", "zh", "?tab=community", "#top")).toBe(
      "/zh/benchmarks?tab=community#top",
    );
    expect(switchLocalePath("/zh/benchmarks", "en", "?tab=community", "#top")).toBe(
      "/benchmarks?tab=community#top",
    );
  });

  it("builds hreflang alternates and locale metadata helpers", () => {
    expect(htmlLang("en")).toBe("en");
    expect(htmlLang("zh")).toBe("zh-CN");
    expect(ogLocale("en")).toBe("en_US");
    expect(ogLocale("zh")).toBe("zh_CN");
    expect(rssLanguage("en")).toBe("en-us");
    expect(rssLanguage("zh")).toBe("zh-cn");

    expect(buildLocaleAlternates("/tools/ollama", "en")).toEqual({
      canonical: "/tools/ollama",
      languages: {
        en: "/tools/ollama",
        "zh-CN": "/zh/tools/ollama",
        "x-default": "/tools/ollama",
      },
    });
    expect(buildLocaleAlternates("/tools/ollama", "zh")).toEqual({
      canonical: "/zh/tools/ollama",
      languages: {
        en: "/tools/ollama",
        "zh-CN": "/zh/tools/ollama",
        "x-default": "/tools/ollama",
      },
    });
  });

  it("formats dates and relative times per locale", () => {
    const base = new Date("2026-12-01T10:00:00Z");
    const later = new Date("2026-12-01T12:00:00Z");

    expect(formatShortDate(base, "en")).toBe("Dec 1");
    expect(formatShortDate(base, "zh")).toBe("12-01");
    expect(formatFullDate(base, "en")).toContain("2026");
    expect(formatFullDate(base, "zh")).toContain("2026年");
    expect(formatRelativeTime(base, later, "en")).toBe("2h ago");
    expect(formatRelativeTime(base, later, "zh")).toBe("2 小时前");

    const invalid = new Date("not-a-valid-date");
    expect(formatRelativeTime(invalid, later, "en")).toBe("");
    expect(formatRelativeTime(invalid, later, "zh")).toBe("");
    expect(formatRelativeTime(base, invalid, "en")).toContain("2026");
    expect(formatShortDate(invalid, "en")).toBe("");
    expect(formatFullDate(invalid, "en")).toBe("");
    expect(formatDateTime(invalid, "en")).toBe("");
    expect(formatIsoDate(invalid)).toBe("");
  });

  it("handles query/hash in detectLocaleFromPathname, collapses repeated /zh prefixes, and guards protocol-relative URLs", () => {
    expect(detectLocaleFromPathname("/zh?q=1")).toBe("zh");
    expect(detectLocaleFromPathname("/zh#top")).toBe("zh");
    expect(detectLocaleFromPathname("/zh/benchmarks?tab=official#top")).toBe("zh");
    expect(detectLocaleFromPathname("/zh-cn?q=1")).toBe("en");

    expect(stripLocalePrefix("/zh/zh/benchmarks")).toEqual({ locale: "zh", pathname: "/benchmarks" });
    expect(stripLocalePrefix("/zh/zh")).toEqual({ locale: "zh", pathname: "/" });
    expect(stripLocalePrefix("/zh//evil.com")).toEqual({ locale: "zh", pathname: "/evil.com" });

    expect(localizePath("/zh/zh/benchmarks?tab=1#top", "en")).toBe("/benchmarks?tab=1#top");
    expect(localizePath("/zh/zh/benchmarks?tab=1#top", "zh")).toBe("/zh/benchmarks?tab=1#top");
    expect(localizePath("/zh//evil.com", "en")).toBe("/evil.com");
    expect(localizePath("//evil.com/path", "zh")).toBe("//evil.com/path");
    expect(localizePath("//evil.com/path", "en")).toBe("//evil.com/path");
    expect(localizePath("/\\evil.com/path", "zh")).toBe("/\\evil.com/path");
  });

  it("ignores Object.prototype keys in i18n catalog overlay lookups", () => {
    for (const protoKey of ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"]) {
      expect(getToolEnOverlay(protoKey)).toBeNull();
      const item = { slug: protoKey, tagline: "Real Tagline", license: "MIT" };
      expect(localizeToolListItem(item, "en")).toEqual(item);
      const detail = {
        slug: protoKey,
        tagline: "Real Tagline",
        summary: "Real Summary",
        bestFor: "Testing",
        highlights: ["H1"],
        hardwareNote: null,
        license: "MIT",
      };
      expect(localizeToolDetail(detail, "en")).toEqual(detail);
      expect(getToolEnglishSearchFields(protoKey, "Tool")).toEqual({ searchTitle: "", searchBody: "" });
    }
  });
});

describe("remembered locale", () => {
  it("redirects only the site entry to the remembered Chinese edition", () => {
    expect(resolveRememberedLocaleRedirect("/", "", "", "zh")).toBe("/zh");
    expect(resolveRememberedLocaleRedirect("/", "?tab=community", "#top", "zh")).toBe(
      "/zh?tab=community#top",
    );
  });

  it("never overrides explicit or deep-linked URLs", () => {
    expect(resolveRememberedLocaleRedirect("/", "", "", "en")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/", "", "", null)).toBeNull();
    expect(resolveRememberedLocaleRedirect("/zh", "", "", "zh")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/directory", "", "", "zh")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/tools/ollama", "", "", "zh")).toBeNull();
  });
});

describe("bilingual content coverage", () => {
  it("covers 100% of seed tools in English without leftover Chinese text", () => {
    const toolsDir = path.join(process.cwd(), "content/seed/tools");
    const seedFiles = readdirSync(toolsDir).filter((file) => file.endsWith(".json"));
    const seedSlugs: string[] = [];

    for (const file of seedFiles) {
      const parsed = seedToolsFileSchema.parse(
        JSON.parse(readFileSync(path.join(toolsDir, file), "utf8")),
      );
      for (const tool of parsed.tools) {
        seedSlugs.push(tool.slug);
        const overlay = getToolEnOverlay(tool.slug);
        expect(overlay, `Missing English overlay for tool "${tool.slug}"`).not.toBeNull();
        expect(overlay!.highlights).toHaveLength(tool.highlights.length);
        expect(CJK_RE.test(overlay!.tagline)).toBe(false);
        expect(CJK_RE.test(overlay!.summary)).toBe(false);
        expect(CJK_RE.test(overlay!.bestFor)).toBe(false);
        for (const item of overlay!.highlights) {
          expect(CJK_RE.test(item)).toBe(false);
        }
        if (tool.hardwareNote) {
          expect(overlay!.hardwareNote).toBeTruthy();
          expect(CJK_RE.test(overlay!.hardwareNote!)).toBe(false);
        }
        if (CJK_RE.test(tool.license)) {
          expect(overlay!.license).toBeTruthy();
          expect(CJK_RE.test(overlay!.license!)).toBe(false);
        }
      }
    }

    expect(listToolEnOverlaySlugs().sort()).toEqual(seedSlugs.sort());
  });

  it("loads English and Chinese blog posts with matching slugs and issue numbers", async () => {
    const [enPosts, zhPosts] = await Promise.all([readAllBlogPosts("en"), readAllBlogPosts("zh")]);
    expect(enPosts.length).toBeGreaterThanOrEqual(4);
    expect(enPosts.map((p) => p.slug)).toEqual(zhPosts.map((p) => p.slug));
    expect(enPosts.map((p) => p.issueNumber)).toEqual(zhPosts.map((p) => p.issueNumber));
    for (const post of enPosts) {
      expect(CJK_RE.test(post.title)).toBe(false);
      expect(CJK_RE.test(post.summary)).toBe(false);
    }
  });
});
