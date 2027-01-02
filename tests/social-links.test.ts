import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SiteFooter } from "@/components/site/site-footer";
import { SITE_SAME_AS_URLS, SITE_SOCIAL_LINKS, SITE_X_HANDLE } from "@/lib/site";
import { renderAboutMarkdown, renderLlmsTxt } from "@/modules/agent-ready/markdown";
import type { AgentSiteSnapshot } from "@/modules/agent-ready/types";
import { AboutPageView } from "@/views/about-page";

const EXPECTED_SOCIALS = [
  { id: "x", label: "X", href: "https://x.com/EvoLocalLab" },
  { id: "github", label: "GitHub", href: "https://github.com/evolocal" },
  { id: "youtube", label: "YouTube", href: "https://www.youtube.com/@evolocal-ai" },
  { id: "huggingface", label: "Hugging Face", href: "https://huggingface.co/evolocal" },
  { id: "modelscope", label: "ModelScope", href: "https://www.modelscope.cn/organization/EvoLocal" },
] as const;

const EMPTY_SNAPSHOT: AgentSiteSnapshot = {
  generatedAt: "2026-12-25T00:00:00.000Z",
  tools: [],
  toolDetails: [],
  benchmarks: [],
  blogEn: [],
  blogZh: [],
  feed: [],
};

describe("站点社交媒体链接", () => {
  it("在 src/lib/site.ts 中维护 5 个官方社媒链接与 Organization sameAs 真相源", () => {
    expect(
      SITE_SOCIAL_LINKS.map(({ id, label, href }) => ({ id, label, href })),
    ).toEqual(EXPECTED_SOCIALS);
    expect(SITE_X_HANDLE).toBe("@EvoLocalLab");
    for (const item of EXPECTED_SOCIALS) {
      expect(SITE_SAME_AS_URLS).toContain(item.href);
    }
  });

  it("SiteFooter 在中英文模式下均渲染 5 个社媒外链及无障碍属性", () => {
    for (const [locale, listAria, newTabHint] of [
      ["en", "EvoLocal Lab social links", "(opens in a new tab)"],
      ["zh", "EvoLocal Lab 社交媒体链接", "（在新标签页打开）"],
    ] as const) {
      const $ = load(renderToStaticMarkup(SiteFooter({ locale })));
      const list = $("ul.v-footer__socials");
      expect(list).toHaveLength(1);
      expect(list.attr("aria-label")).toBe(listAria);

      const links = list.find("a.v-footer__icon-btn");
      expect(links).toHaveLength(EXPECTED_SOCIALS.length);

      EXPECTED_SOCIALS.forEach((expected, index) => {
        const link = links.eq(index);
        expect(link.attr("href")).toBe(expected.href);
        expect(link.attr("target")).toBe("_blank");
        expect(link.attr("rel")).toBe("noopener noreferrer");
        expect(link.attr("aria-label")).toContain(expected.label);
        expect(link.attr("aria-label")).toContain(newTabHint);
        expect(link.attr("title")).toContain(expected.label);
        expect(link.find('svg[aria-hidden="true"]')).toHaveLength(1);
      });
    }
  });

  it("AboutPageView 渲染带可见标签的社媒入口并同步 Organization JSON-LD sameAs", () => {
    for (const [locale, listAria] of [
      ["en", "EvoLocal Lab social channels"],
      ["zh", "EvoLocal Lab 社交媒体渠道"],
    ] as const) {
      const $ = load(renderToStaticMarkup(AboutPageView({ locale })));
      const list = $("ul.ab-close__socials");
      expect(list).toHaveLength(1);
      expect(list.attr("aria-label")).toBe(listAria);

      const links = list.find("a.ab-close__social-link");
      expect(links).toHaveLength(EXPECTED_SOCIALS.length);

      EXPECTED_SOCIALS.forEach((expected, index) => {
        const link = links.eq(index);
        expect(link.attr("href")).toBe(expected.href);
        expect(link.attr("target")).toBe("_blank");
        expect(link.attr("rel")).toBe("noopener noreferrer");
        expect(link.text()).toContain(expected.label);
      });

      const ldScript = $('script[type="application/ld+json"]').first().text();
      const orgLd = JSON.parse(ldScript) as { "@type": string; sameAs: string[] };
      expect(orgLd["@type"]).toBe("Organization");
      for (const expected of EXPECTED_SOCIALS) {
        expect(orgLd.sameAs).toContain(expected.href);
      }
    }
  });

  it("同一页面渲染多个 Hugging Face 图标时生成唯一 mask ID", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        AboutPageView({ locale: "en" }),
        SiteFooter({ locale: "en" }),
      ),
    );
    const $ = load(html);
    const maskIds = $("mask")
      .map((_, el) => $(el).attr("id"))
      .get();
    expect(maskIds.length).toBeGreaterThanOrEqual(2);
    expect(new Set(maskIds).size).toBe(maskIds.length);
  });

  it("RootLayout Twitter 元数据与 AgentReady 文档包含最新社媒链接", () => {
    const layoutSource = readFileSync(path.resolve(process.cwd(), "src/app/root-document.tsx"), "utf8");
    expect(layoutSource).toContain("SITE_X_HANDLE");
    expect(layoutSource).toMatch(/twitter:\s*\{\s*card:\s*"summary",\s*site:\s*SITE_X_HANDLE\s*\}/);

    const llmsTxt = renderLlmsTxt(EMPTY_SNAPSHOT, "https://evolocal.ai");
    const aboutEn = renderAboutMarkdown("https://evolocal.ai", "en");
    const aboutZh = renderAboutMarkdown("https://evolocal.ai", "zh");

    for (const doc of [llmsTxt, aboutEn, aboutZh]) {
      for (const expected of EXPECTED_SOCIALS) {
        expect(doc).toContain(expected.href);
      }
    }
  });
});
