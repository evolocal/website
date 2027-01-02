import { runInNewContext } from "node:vm";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import HomePage from "@/app/(en)/(landing)/page";
import ZhHomePage from "@/app/zh/(landing)/page";
import ZhStatic404Page from "@/app/zh/404/page";
import ZhNotFound from "@/app/zh/not-found";
import { AboutSeal } from "@/components/about/about-seal";
import {
  COMMUNITY_SPOTLIGHT_FALLBACK,
  CommunityToolSpotlight,
} from "@/components/site/community-tool-spotlight";
import { LOCALE_ENTRY_SCRIPT } from "@/lib/i18n/entry-script";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { getContentMessages } from "@/lib/i18n/messages/content";
import {
  LOCALE_PREFERENCE_KEY,
  resolveRememberedLocaleRedirect,
} from "@/lib/i18n/preference";
import { switchLocalePath } from "@/lib/i18n/routing";
import { AboutPageView } from "@/views/about-page";

describe("Wave 3 Module 1 — Landing & About de-jargonization", () => {
  it("replaces unexplained Magpie jargon on Landing and Directory Spotlight with local OpenAI API & MCP copy", () => {
    const $en = load(renderToStaticMarkup(createElement(HomePage)));
    const $zh = load(renderToStaticMarkup(createElement(ZhHomePage)));

    const enSection = $en("main section#inferyard");
    const zhSection = $zh("main section#inferyard");

    expect(enSection.text()).not.toMatch(/magpie/i);
    expect(zhSection.text()).not.toMatch(/magpie/i);
    expect(enSection.text()).toContain("OpenAI");
    expect(enSection.text()).toContain("MCP");
    expect(zhSection.text()).toContain("OpenAI");
    expect(zhSection.text()).toContain("MCP");

    const zhStarLink = zhSection.find('a[href="https://github.com/evolocal/inferyard"]');
    expect(zhStarLink.text()).not.toContain("Star on GitHub");
    expect(zhStarLink.attr("title") ?? "").not.toContain("Star InferYard on GitHub");
    expect(zhStarLink.text()).toMatch(/标星/);

    const $spotEn = load(
      renderToStaticMarkup(
        createElement(CommunityToolSpotlight, {
          tool: COMMUNITY_SPOTLIGHT_FALLBACK,
          locale: "en",
        }),
      ),
    );
    const $spotZh = load(
      renderToStaticMarkup(
        createElement(CommunityToolSpotlight, {
          tool: COMMUNITY_SPOTLIGHT_FALLBACK,
          locale: "zh",
        }),
      ),
    );
    expect($spotEn.text()).not.toMatch(/magpie/i);
    expect($spotZh.text()).not.toMatch(/magpie/i);
    expect($spotEn.text()).toContain("OpenAI");
    expect($spotZh.text()).toContain("OpenAI");
    expect($spotZh.text()).toContain("实测榜单");
    expect($spotZh.text()).not.toContain("社区测评榜");
  });

  it("clarifies EvoLocal Lab and InferYard relationship on About in EN and ZH, and localizes AboutSeal", () => {
    const $aboutEn = load(renderToStaticMarkup(AboutPageView({ locale: "en" })));
    const $aboutZh = load(renderToStaticMarkup(AboutPageView({ locale: "zh" })));

    const enLead = $aboutEn(".ab-hero__lead").text();
    const zhLead = $aboutZh(".ab-hero__lead").text();

    expect(enLead).toContain("EvoLocal Lab");
    expect(enLead).toContain("InferYard");
    expect(enLead).toMatch(/workbench|CLI/i);

    expect(zhLead).toContain("EvoLocal Lab");
    expect(zhLead).toContain("InferYard");
    expect(zhLead).toMatch(/工作台/);

    const $sealEn = load(renderToStaticMarkup(createElement(AboutSeal, { locale: "en" })));
    const $sealZh = load(renderToStaticMarkup(createElement(AboutSeal, { locale: "zh" })));

    expect($sealEn.text()).not.toContain("COLOPHON");
    expect($sealEn.text()).toContain("EST. 2026");

    expect($sealZh.text()).not.toContain("RUN LOCALLY");
    expect($sealZh.text()).not.toContain("SOURCES CHECKED");
    expect($sealZh.text()).not.toContain("EST. 2026");
    expect($sealZh.text()).not.toContain("COLOPHON");
    expect($sealZh.text()).not.toContain("编纂志");
    expect($sealZh.text()).toContain("本地运行");
    expect($sealZh.text()).toContain("2026");
  });
});

describe("Wave 3 Module 1 — Chinese 404 route & terminology glossary", () => {
  it("renders Simplified Chinese 404 page and links for both app/zh/not-found and static /zh/404", () => {
    for (const Component of [ZhNotFound, ZhStatic404Page]) {
      const $ = load(renderToStaticMarkup(createElement(Component)));
      expect($("h1").text()).toContain("这一页不在目录里");
      expect($('main a[href="/zh"]')).toHaveLength(1);
      expect($('main a[href="/zh/directory"]')).toHaveLength(1);
      expect($('main a[href="/zh/benchmarks"]')).toHaveLength(1);
      expect($('main a[href="/zh/search"]')).toHaveLength(1);
    }
  });

  it("unifies /zh/benchmarks naming and replaces glossary forbidden terms in ZH messages", () => {
    const contentZh = getContentMessages("zh");
    const benchmarksZh = getBenchmarksMessages("zh");
    const hubZh = getBenchmarksHubMessages("zh");
    const communityEn = getCommunityMessages("en");
    const communityZh = getCommunityMessages("zh");

    expect(contentZh.spotlight.benchmarksCta).toBe("实测榜单");
    expect(contentZh.toolDetail.benchmarksCta).toBe("实测榜单");

    expect(benchmarksZh.rowDetail.reasoningLabel).toBe("思考模式");
    expect(hubZh.compare.rows.reasoning).toBe("思考模式");
    expect(hubZh.submissionsPage.allSuites).toBe("全部测评集");
    expect(hubZh.submissionsPage.colSuite).toBe("赛道 / 测评集");
    expect(hubZh.shell.guideDrawerSub).not.toContain("题集");
    expect(benchmarksZh.page.metaDescription).not.toContain("题集");
    expect(benchmarksZh.inferyardGuide.descriptionMain).not.toContain("题集");
    expect(benchmarksZh.inferyardGuide.step2AfterAction).not.toContain("题集");
    expect(benchmarksZh.rowDetail.reproduceInInferYardHint).not.toContain("题集");
    expect(benchmarksZh.pelicanPage.metaDescription).not.toContain("题包");
    expect(benchmarksZh.pelicanPage.metaDescription).toContain("测评集");
    expect(benchmarksZh.pelicanGallery.empty).not.toContain("题包");
    expect(benchmarksZh.pelicanGallery.empty).toContain("测评集");
    expect(benchmarksZh.rowDetail.suiteBundleLabel).not.toContain("题包");
    expect(benchmarksZh.rowDetail.suiteBundleLabel).toContain("测评集");

    expect(communityEn.authCallback.authErrorBadge).toBe("AUTH ERROR");
    expect(communityEn.authCallback.authenticatingBadge).toBe("AUTHENTICATING");
    expect(communityZh.me.notConfiguredBadge).not.toBe("NOT CONFIGURED");
    expect(communityZh.me.loadingBadge).not.toBe("LOADING");
    expect(communityZh.me.oauthBadge).not.toBe("GITHUB OAUTH");
    expect(communityZh.authCallback.authErrorBadge).toBe("登录出错");
    expect(communityZh.authCallback.authenticatingBadge).toBe("正在验证");
  });
});

describe("Wave 3 Module 1 — Remembered locale preference on subpaths without redirect loops", () => {
  it("redirects English public subpaths for saved zh users while respecting ?lang= overrides and non-localized paths", () => {
    expect(resolveRememberedLocaleRedirect("/", "", "", "zh")).toBe("/zh");
    expect(resolveRememberedLocaleRedirect("/directory", "?category=inference", "#top", "zh")).toBe(
      "/zh/directory?category=inference#top",
    );
    expect(resolveRememberedLocaleRedirect("/benchmarks/core", "", "", "zh")).toBe(
      "/zh/benchmarks/core",
    );
    expect(resolveRememberedLocaleRedirect("/me", "", "#feedback", "zh")).toBe("/zh/me#feedback");
    expect(resolveRememberedLocaleRedirect("/u", "?login=alice", "", "zh")).toBe(
      "/zh/u?login=alice",
    );

    expect(resolveRememberedLocaleRedirect("/directory", "?lang=en", "", "zh")).toBeNull();
    expect(
      resolveRememberedLocaleRedirect("/benchmarks/core", "?sort=speed&lang=en", "", "zh"),
    ).toBeNull();
    expect(resolveRememberedLocaleRedirect("/directory", "?lang=zh&q=gguf", "", "en")).toBe(
      "/zh/directory?lang=zh&q=gguf",
    );
    expect(
      resolveRememberedLocaleRedirect("/zh/directory", "?lang=zh&q=gguf", "", "en"),
    ).toBeNull();
    expect(resolveRememberedLocaleRedirect("/zh/directory", "?lang=en&q=gguf", "#top", "zh")).toBe(
      "/directory?lang=en&q=gguf#top",
    );
    expect(
      resolveRememberedLocaleRedirect("/directory", "?lang=en&q=gguf", "#top", "zh"),
    ).toBeNull();
    expect(switchLocalePath("/zh/directory", "en", "?lang=zh&q=gguf", "#top")).toBe(
      "/directory?q=gguf#top",
    );
    expect(switchLocalePath("/directory", "zh", "?lang=en&q=gguf", "#top")).toBe(
      "/zh/directory?q=gguf#top",
    );

    expect(resolveRememberedLocaleRedirect("/directory", "", "", "en")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/directory", "", "", null)).toBeNull();
    expect(resolveRememberedLocaleRedirect("/zh/directory", "", "", "zh")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/admin/feedback", "", "", "zh")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/auth/callback", "?next=/zh/me", "", "zh")).toBeNull();
    expect(resolveRememberedLocaleRedirect("/feed.xml", "", "", "zh")).toBeNull();
  });

  it("applies the same subpath redirect and ?lang=en override in LOCALE_ENTRY_SCRIPT", () => {
    const runScript = (options: {
      pathname: string;
      search?: string;
      hash?: string;
      stored?: string | null;
    }) => {
      const documentElement = { lang: "en" };
      let replacedTo: string | null = null;
      const sandbox = {
        document: { documentElement },
        location: {
          pathname: options.pathname,
          search: options.search ?? "",
          hash: options.hash ?? "",
          replace(next: string) {
            replacedTo = next;
          },
        },
        localStorage: {
          getItem(key: string) {
            return key === LOCALE_PREFERENCE_KEY ? (options.stored ?? null) : null;
          },
        },
      };
      runInNewContext(LOCALE_ENTRY_SCRIPT, sandbox);
      return { lang: documentElement.lang, replacedTo };
    };

    expect(
      runScript({ pathname: "/benchmarks/core", search: "?sort=speed", stored: "zh" }),
    ).toEqual({
      lang: "en",
      replacedTo: "/zh/benchmarks/core?sort=speed",
    });

    expect(
      runScript({ pathname: "/benchmarks/core", search: "?lang=en", stored: "zh" }),
    ).toEqual({
      lang: "en",
      replacedTo: null,
    });

    expect(
      runScript({ pathname: "/zh/directory", search: "?lang=en&q=gguf", hash: "#top", stored: "zh" }),
    ).toEqual({
      lang: "zh-CN",
      replacedTo: "/directory?lang=en&q=gguf#top",
    });
    expect(
      runScript({ pathname: "/directory", search: "?lang=en&q=gguf", hash: "#top", stored: "zh" }),
    ).toEqual({
      lang: "en",
      replacedTo: null,
    });

    expect(
      runScript({ pathname: "/directory", search: "?q=gguf", stored: "en" }),
    ).toEqual({
      lang: "en",
      replacedTo: null,
    });

    expect(
      runScript({ pathname: "/auth/callback", search: "?next=/zh/me", stored: "zh" }),
    ).toEqual({
      lang: "en",
      replacedTo: null,
    });
  });
});
