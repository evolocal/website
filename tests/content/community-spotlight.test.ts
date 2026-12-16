import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { InferYardGuide } from "@/components/site/benchmarks-inferyard";
import {
  COMMUNITY_SPOTLIGHT_FALLBACK,
  COMMUNITY_SPOTLIGHT_SLUG,
  CommunityToolSpotlight,
} from "@/components/site/community-tool-spotlight";
import { seedToolsFileSchema } from "@/modules/content/seed-schema";
import { getToolLogo } from "@/modules/content/tool-logos";

const RESOURCES_FILE = path.join(process.cwd(), "content/seed/tools/resources.json");

describe("CommunityToolSpotlight (InferYard)", () => {
  it("InferYard 已按 schema 收录于种子目录并具备官方 Logo", () => {
    const parsed = seedToolsFileSchema.parse(JSON.parse(readFileSync(RESOURCES_FILE, "utf8")));
    const inferyard = parsed.tools.find((item) => item.slug === COMMUNITY_SPOTLIGHT_SLUG);

    expect(inferyard).toBeDefined();
    expect(inferyard?.featured).toBe(true);
    expect(inferyard?.isOpenSource).toBe(true);
    expect(inferyard?.license).toBe("MIT");
    expect(getToolLogo(COMMUNITY_SPOTLIGHT_SLUG)?.src).toBe("/images/tools/inferyard.svg");
  });

  it("在有条目数据与降级空值两种状态下均能正确渲染中英文社区出品图版", () => {
    const htmlWithToolEn = renderToStaticMarkup(
      createElement(CommunityToolSpotlight, {
        tool: { ...COMMUNITY_SPOTLIGHT_FALLBACK, stars: 128 },
      }),
    );
    expect(htmlWithToolEn).toContain("InferYard");
    expect(htmlWithToolEn).toContain("COMMUNITY");
    expect(htmlWithToolEn).toContain('href="/tools/inferyard"');
    expect(htmlWithToolEn).toContain('href="/benchmarks"');
    expect(htmlWithToolEn).toContain("128");

    const htmlFallbackEn = renderToStaticMarkup(
      createElement(CommunityToolSpotlight, { tool: null }),
    );
    expect(htmlFallbackEn).toContain("InferYard");
    expect(htmlFallbackEn).toContain("COMMUNITY");
    expect(htmlFallbackEn).not.toContain('href="/tools/inferyard"');
    expect(htmlFallbackEn).toContain('href="https://github.com/evolocal/inferyard"');

    const htmlWithToolZh = renderToStaticMarkup(
      createElement(CommunityToolSpotlight, {
        tool: { ...COMMUNITY_SPOTLIGHT_FALLBACK, stars: 128 },
        locale: "zh",
      }),
    );
    expect(htmlWithToolZh).toContain("社区出品");
    expect(htmlWithToolZh).toContain('href="/zh/tools/inferyard"');
    expect(htmlWithToolZh).toContain('href="/zh/benchmarks"');
  });
});

it("实测榜单中英文均提供 Studio 下载与 Star 入口，展开后展示推送指引与我的空间链接", () => {
  const repo = "https://github.com/evolocal/inferyard";

  const $en = load(renderToStaticMarkup(createElement(InferYardGuide)));
  const actionsEn = $en("a").not("details a");
  expect($en('img[src="/images/tools/inferyard.svg"]')).toHaveLength(1);
  expect(actionsEn.filter(`[href="${repo}/releases/latest"]`).text()).toContain("Studio");
  expect(actionsEn.filter(`[href="${repo}"]`).text()).toContain("github.com/evolocal/inferyard");
  expect(actionsEn.filter(`[href="${repo}"]`).text()).toContain("Star");

  const guideEn = $en("details");
  expect(guideEn.is("[open]")).toBe(false);
  expect(guideEn.find("summary").text()).toMatch(/upload/i);
  expect(guideEn.text()).toContain("inferyard CLI");
  expect(guideEn.text()).toContain("New Benchmark");
  expect(guideEn.text()).toContain("Push to Community");
  expect(guideEn.find('a[href="/me"]')).toHaveLength(1);

  const $zh = load(renderToStaticMarkup(createElement(InferYardGuide, { locale: "zh" })));
  const guideZh = $zh("details");
  expect(guideZh.find("summary").text()).toContain("上传");
  expect(guideZh.text()).toContain("inferyard CLI");
  expect(guideZh.text()).toContain("新建测评");
  expect(guideZh.text()).toContain("推送到社区");
  expect(guideZh.find('a[href="/zh/me"]')).toHaveLength(1);
});
