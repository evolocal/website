import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LandingInferYard } from "@/components/landing/landing-inferyard";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { shortLicense, ToolRow } from "@/components/site/tool-row";
import { ListRow } from "@/components/ui/list-row";
import type { ToolListItem } from "@/modules/content/queries";

const SRC_DIR = path.resolve(process.cwd(), "src");

describe("首次访问导航与列表行体验修复", () => {
  it("RootLayout 在 <html> 上声明 data-scroll-behavior=\"smooth\"", () => {
    const layoutSource = readFileSync(path.join(SRC_DIR, "app/layout.tsx"), "utf8");
    expect(layoutSource).toMatch(/<html[\s\S]*?data-scroll-behavior="smooth"/);
  });

  it("ListRow 使用单一 stretched-link 覆盖整行且移除 media 冗余嵌套链接", () => {
    const html = renderToStaticMarkup(
      createElement(
        "ul",
        null,
        createElement(
          ListRow,
          {
            href: "/tools/inferyard",
            title: "InferYard",
            media: createElement("span", { className: "tool-logo" }, "IY"),
            folio: "Apache-2.0 · 8 GB",
          },
          "Local AI workbench",
        ),
      ),
    );
    const $ = load(html);
    const li = $("li");
    expect(li).toHaveLength(1);
    expect(li.attr("class")?.split(/\s+/)).toContain("relative");

    const links = li.find("a");
    expect(links).toHaveLength(1);
    expect(links.attr("href")).toBe("/tools/inferyard");
    const linkClasses = links.attr("class")?.split(/\s+/) ?? [];
    expect(linkClasses).toEqual(
      expect.arrayContaining([
        "after:absolute",
        "after:inset-0",
        "after:content-['']",
        "rounded-none",
        "focus-visible:outline-offset-4",
      ]),
    );

    const mediaWrapper = li.find('[aria-hidden="true"]').first();
    expect(mediaWrapper.prop("tagName")).toBe("DIV");
    expect(mediaWrapper.find(".tool-logo")).toHaveLength(1);
  });

  it("ListRow size=\"sm\" 固定数据栏宽度并允许换行，且 ToolRow compact 宽窄容器自适应排布", () => {
    const sampleTool: ToolListItem = {
      slug: "mistral",
      name: "Mistral",
      tagline: "开放权重模型家族",
      category: "models",
      platforms: ["linux", "macos"],
      hardware: "cpu",
      pricing: "open",
      isOpenSource: true,
      license: "Apache 2.0；Large 4 为改版 MIT，限 MaaS 业务",
      stars: null,
      featured: false,
      verifiedAt: null,
      topicSlugs: [],
    };

    expect(shortLicense("Apache 2.0；Large 4 为改版 MIT，限 MaaS 业务")).toBe("Apache 2.0");
    expect(shortLicense("Apache 2.0; Large 4 uses a modified MIT license")).toBe("Apache 2.0");
    expect(shortLicense("Apache-2.0（JetBrains 插件未开源）")).toBe("Apache-2.0");

    const html = renderToStaticMarkup(
      createElement("ul", null, createElement(ToolRow, { tool: sampleTool, compact: true, locale: "zh" })),
    );
    const $ = load(html);
    const folio = $("li > div > span.font-mono");
    expect(folio).toHaveLength(1);
    const folioClasses = folio.attr("class")?.split(/\s+/) ?? [];
    expect(folioClasses).toContain("@md:w-44");
    expect(folioClasses).toContain("@md:whitespace-normal");
    expect(folioClasses).not.toContain("@md:whitespace-nowrap");
    expect(folioClasses).toContain("col-start-2");
    expect(folioClasses).toContain("@md:col-start-3");

    const folioParts = folio.children("span").map((_, el) => $(el).text().trim()).get();
    expect(folioParts).toEqual(["Apache 2.0 · CPU 即可", "Apache 2.0", "CPU 即可"]);
  });

  it("SiteHeader 顶栏 .v-nav__end 提供中英文站内搜索图标入口并复用现有文案", () => {
    const $en = load(renderToStaticMarkup(createElement(SiteHeader, { locale: "en" })));
    const enSearch = $en('.v-nav__end > a.v-nav__search[href="/search"]');
    expect(enSearch).toHaveLength(1);
    expect(enSearch.attr("aria-label")).toBe("Site search");
    expect(enSearch.attr("title")).toBe("Site search");
    expect(enSearch.find('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(enSearch.find("svg").attr("width")).toBe("16");
    expect(enSearch.find("svg").attr("height")).toBe("16");
    expect($en('#v-mobile-drawer a[href="/search"]')).toHaveLength(1);

    const $zh = load(renderToStaticMarkup(createElement(SiteHeader, { locale: "zh" })));
    const zhSearch = $zh('.v-nav__end > a.v-nav__search[href="/zh/search"]');
    expect(zhSearch).toHaveLength(1);
    expect(zhSearch.attr("aria-label")).toBe("站内搜索");
    expect(zhSearch.attr("title")).toBe("站内搜索");
    expect($zh('#v-mobile-drawer a[href="/zh/search"]')).toHaveLength(1);

    const chromeCss = readFileSync(path.join(SRC_DIR, "components/site/site-chrome.css"), "utf8");
    expect(chromeCss).toContain(".v-nav .v-nav__end > a.v-nav__search");
    expect(chromeCss).toMatch(/\.v-nav \.v-nav__end > a\.v-nav__search\s*\{[\s\S]*?border-radius:\s*0;/);
    expect(chromeCss).toMatch(/\.v-nav \.v-nav__end > a\.v-nav__search\s*\{[\s\S]*?box-shadow:\s*none;/);
  });

  it("SiteFooter 与 LandingInferYard 统一指向 InferYard 详情页", () => {
    const $footerEn = load(renderToStaticMarkup(SiteFooter({ locale: "en" })));
    expect($footerEn('a[href="/tools/inferyard"]').text()).toBe("Overview");
    expect($footerEn('a[href="/#inferyard"]')).toHaveLength(0);

    const $footerZh = load(renderToStaticMarkup(SiteFooter({ locale: "zh" })));
    expect($footerZh('a[href="/zh/tools/inferyard"]').text()).toBe("项目介绍");
    expect($footerZh('a[href="/zh#inferyard"]')).toHaveLength(0);

    const $landingEn = load(renderToStaticMarkup(LandingInferYard({ locale: "en" })));
    expect($landingEn('.v-inferyard__actions a[href="/tools/inferyard"]').text()).toContain("Project Details");

    const $landingZh = load(renderToStaticMarkup(LandingInferYard({ locale: "zh" })));
    expect($landingZh('.v-inferyard__actions a[href="/zh/tools/inferyard"]').text()).toContain("项目详情");
  });

  it("AuthNavControl 监听 pageshow 并在 bfcache 恢复时复位 busy 状态", () => {
    const authSource = readFileSync(path.join(SRC_DIR, "components/site/auth-nav-control.tsx"), "utf8");
    expect(authSource).toContain('addEventListener("pageshow"');
    expect(authSource).toContain('removeEventListener("pageshow"');
    expect(authSource).toContain("event.persisted");
    expect(authSource).toContain("setBusy(false)");
  });
});
