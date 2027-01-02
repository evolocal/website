import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import HomePage from "@/app/(en)/(landing)/page";
import AboutPage from "@/app/(en)/(site)/about/page";
import ZhHomePage from "@/app/zh/(landing)/page";
import ZhAboutPage from "@/app/zh/(site)/about/page";
import { getPartnerCommunities, getPartnerCommunitiesCopy } from "@/lib/partners";

const CJK_RE = /[\u4e00-\u9fff]/;

const EXPECTED_PARTNERS = [
  { slug: "kaiyuanshe", zhName: "开源社", enName: "KaiSource", url: "https://kaiyuanshe.cn/" },
  {
    slug: "chance-foundation",
    zhName: "天工开物开源基金会",
    enName: "Chance Open Source Foundation",
    url: "https://chancefoundation.org.cn/",
  },
  { slug: "gcc", zhName: "GCC", enName: "GCC", url: "https://www.gccofficial.org/" },
  { slug: "opendigger", zhName: "OpenDigger", enName: "OpenDigger", url: "https://open-digger.cn/" },
  { slug: "openshare", zhName: "OpenShare", enName: "OpenShare", url: "https://open-share.com/" },
] as const;

describe("合作社区展示（首页底部 + 关于页，中英双语）", () => {
  it("所有合作社区都提供本地托管 Logo，且英文文案不含中文残留", () => {
    const enPartners = getPartnerCommunities("en");
    const zhPartners = getPartnerCommunities("zh");
    const enCopy = getPartnerCommunitiesCopy("en");

    expect(enPartners).toHaveLength(EXPECTED_PARTNERS.length);
    expect(zhPartners).toHaveLength(EXPECTED_PARTNERS.length);
    expect(CJK_RE.test(enCopy.heading)).toBe(false);
    expect(CJK_RE.test(enCopy.listAriaLabel)).toBe(false);

    for (const [idx, expected] of EXPECTED_PARTNERS.entries()) {
      const en = enPartners[idx]!;
      const zh = zhPartners[idx]!;
      expect(en.slug).toBe(expected.slug);
      expect(en.name).toBe(expected.enName);
      expect(zh.name).toBe(expected.zhName);
      expect(en.url).toBe(expected.url);
      expect(zh.url).toBe(expected.url);
      expect(CJK_RE.test(en.name)).toBe(false);

      const publicLogoPath = path.join(process.cwd(), "public", en.logoSrc.replace(/^\//, ""));
      expect(existsSync(publicLogoPath), `Missing partner logo: ${publicLogoPath}`).toBe(true);
    }
  });

  it("英文与中文首页底部均渲染 5 个合作社区链接和 Logo", () => {
    const $en = load(renderToStaticMarkup(createElement(HomePage)));
    const $zh = load(renderToStaticMarkup(createElement(ZhHomePage)));

    const enSection = $en("main section#partners");
    const zhSection = $zh("main section#partners");

    expect(enSection.find("h2").text()).toBe("Partner Communities");
    expect(zhSection.find("h2").text()).toBe("合作社区");
    expect(CJK_RE.test(enSection.text())).toBe(false);

    for (const expected of EXPECTED_PARTNERS) {
      const enLink = enSection.find(`a[href="${expected.url}"]`);
      const zhLink = zhSection.find(`a[href="${expected.url}"]`);
      expect(enLink).toHaveLength(1);
      expect(zhLink).toHaveLength(1);
      expect(enLink.attr("target")).toBe("_blank");
      expect(enLink.attr("rel")).toBe("noopener noreferrer");
      expect(enLink.find("img")).toHaveLength(1);
      expect(zhLink.find("img")).toHaveLength(1);
      expect(enLink.text()).toContain(expected.enName);
      expect(zhLink.text()).toContain(expected.zhName);
    }
  });

  it("英文与中文关于页均渲染合作社区章节", () => {
    const $en = load(renderToStaticMarkup(createElement(AboutPage)));
    const $zh = load(renderToStaticMarkup(createElement(ZhAboutPage)));

    const enSection = $en('section[aria-labelledby="ab-partners-heading"]');
    const zhSection = $zh('section[aria-labelledby="ab-partners-heading"]');

    expect(enSection.find("h2").text()).toBe("Partner Communities");
    expect(zhSection.find("h2").text()).toBe("合作社区");
    expect(CJK_RE.test(enSection.text())).toBe(false);

    for (const expected of EXPECTED_PARTNERS) {
      expect(enSection.find(`a[href="${expected.url}"]`)).toHaveLength(1);
      expect(zhSection.find(`a[href="${expected.url}"]`)).toHaveLength(1);
    }
  });

  it("合作社区 Logo 默认呈现单色印章态，仅在悬停或聚焦时还原原色", () => {
    const cssPath = path.join(process.cwd(), "src/components/site/partner-communities.css");
    const css = readFileSync(cssPath, "utf8");

    expect(css).toMatch(/\.partner-strip__logo\s*\{[^}]*filter:\s*grayscale\(1\)/s);
    expect(css).toMatch(/\.partner-strip__icon\s*\{[^}]*filter:\s*grayscale\(1\)/s);
    expect(css).toMatch(/\.partner-strip__logo\[data-tone="dark"\]\s*\{[^}]*filter:/s);
    expect(css).toMatch(
      /\.partner-strip__link:is\(:hover,\s*:focus-visible\)\s*:is\(\.partner-strip__logo,\s*\.partner-strip__icon\)\s*\{[^}]*filter:\s*none;/s,
    );
    expect(css).toMatch(
      /\.dark\s+\.partner-strip__link:is\(:hover,\s*:focus-visible\)\s+\.partner-strip__logo\[data-tone="dark"\]\s*\{[^}]*filter:\s*invert\(1\);/s,
    );
  });
});
