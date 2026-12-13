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

  it("在有条目数据与降级空值两种状态下均能正确渲染社区出品图版", () => {
    const htmlWithTool = renderToStaticMarkup(
      createElement(CommunityToolSpotlight, {
        tool: { ...COMMUNITY_SPOTLIGHT_FALLBACK, stars: 128 },
      }),
    );
    expect(htmlWithTool).toContain("InferYard");
    expect(htmlWithTool).toContain("社区出品");
    expect(htmlWithTool).toContain('href="/tools/inferyard"');
    expect(htmlWithTool).toContain('href="/benchmarks"');
    expect(htmlWithTool).toContain("128");

    const htmlFallback = renderToStaticMarkup(
      createElement(CommunityToolSpotlight, { tool: null }),
    );
    expect(htmlFallback).toContain("InferYard");
    expect(htmlFallback).toContain("社区出品");
    expect(htmlFallback).not.toContain('href="/tools/inferyard"');
    expect(htmlFallback).toContain('href="https://github.com/sunny0826/inferyard"');
  });
});

it("实测榜单直接提供 Studio 下载与 Star 入口，展开后可按 Studio 实际操作推送摘要并查看进度", () => {
  const $ = load(renderToStaticMarkup(createElement(InferYardGuide)));
  const repo = "https://github.com/sunny0826/inferyard";
  const actions = $("a").not("details a");
  expect($('img[src="/images/tools/inferyard.svg"]')).toHaveLength(1);
  expect(actions.filter(`[href="${repo}/releases/latest"]`).text()).toContain("Studio");
  expect(actions.filter(`[href="${repo}"]`).text()).toContain("github.com/sunny0826/inferyard");
  expect(actions.filter(`[href="${repo}"]`).text()).toContain("Star");

  const guide = $("details");
  expect(guide.is("[open]")).toBe(false);
  expect(guide.find("summary").text()).toContain("上传");
  expect(guide.text()).toContain("新建测评");
  expect(guide.text()).toContain("推送到社区");
  expect(guide.find('a[href="/me"]')).toHaveLength(1);
});
