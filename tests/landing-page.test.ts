import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import HomePage, { generateMetadata } from "@/app/(landing)/page";
import ZhHomePage, { generateMetadata as generateZhMetadata } from "@/app/zh/(landing)/page";
import { INFERYARD_DOWNLOAD_URL, INFERYARD_REPO_URL } from "@/lib/site";

describe("官网首页（默认英文 + /zh 中文）", () => {
  const $ = load(renderToStaticMarkup(createElement(HomePage)));
  const $zh = load(renderToStaticMarkup(createElement(ZhHomePage)));

  it("默认英文首屏和分享摘要介绍本地 AI 社区，项目介绍留在独立区块", async () => {
    const hero = $("section[aria-labelledby='hero-title']");
    const metadata = await generateMetadata();
    for (const description of [hero.text(), metadata.description, metadata.openGraph?.description]) {
      expect(description).toContain("community for running AI locally");
      expect(description).not.toMatch(/InferYard|Magpie/);
    }
    expect(hero.find('a[href="/directory"]')).toHaveLength(1);
    expect(hero.find('a[href="/benchmarks"]')).toHaveLength(1);
    expect($('header a[href="/zh"]')).toHaveLength(2);
  });

  it("中文首页 /zh 渲染完整中文内容和本地化链接", async () => {
    const hero = $zh("section[aria-labelledby='hero-title']");
    const metadata = await generateZhMetadata();
    for (const description of [hero.text(), metadata.description, metadata.openGraph?.description]) {
      expect(description).toContain("本地 AI 社区");
      expect(description).not.toMatch(/InferYard|Magpie|技术方案/);
    }
    expect(hero.find('a[href="/zh/directory"]')).toHaveLength(1);
    expect(hero.find('a[href="/zh/benchmarks"]')).toHaveLength(1);
    expect($zh('footer a[href="/zh/tools/inferyard"]')).toHaveLength(1);
  });

  it("从首页和页脚进入社区项目，提供 GitHub Star、Studio 下载、项目详情和实测榜单入口", () => {
    expect($('main a[href="#inferyard"]').text()).toContain("InferYard");
    expect($('footer a[href="/tools/inferyard"]')).toHaveLength(1);
    const section = $("main section#inferyard");
    expect(section.find("h2").text()).toContain("InferYard");
    expect(section.find("p").text()).toContain("EvoLocal Lab community");
    expect(section.find("p").text()).toContain("inferyard CLI");
    expect($zh("main section#inferyard p").text()).toContain("inferyard CLI");
    expect(section.find(`a[href="${INFERYARD_REPO_URL}"]`).text()).toContain("Star on GitHub");
    expect(section.find(`a[href="${INFERYARD_DOWNLOAD_URL}"]`)).toHaveLength(1);
    expect(section.find('a[href="/tools/inferyard"]')).toHaveLength(1);
    expect($zh('main section#inferyard a[href="/zh/tools/inferyard"]')).toHaveLength(1);
    expect(section.find('a[href="/benchmarks"]')).toHaveLength(1);
  });

  it("介绍模型推荐、多种推理引擎和本地 OpenAI API / MCP 接入，不绑定特定题量", () => {
    const intro = $("main section#inferyard").text();
    expect(intro).toMatch(/recommend models/i);
    expect(intro).toContain("llama.cpp");
    expect(intro).toContain("vLLM");
    expect(intro).toContain("OpenAI");
    expect(intro).toContain("MCP");
    expect(intro).not.toMatch(/Magpie/i);

    const zhIntro = $zh("main section#inferyard").text();
    expect(zhIntro).toMatch(/推荐模型/);
    expect(zhIntro).toContain("OpenAI");
    expect(zhIntro).toContain("MCP");
    expect(zhIntro).not.toMatch(/Magpie/i);
    expect(zhIntro).not.toMatch(/\d+\s*道中文题/);
  });

  it("导航、正文和页脚不再指向技术方案", () => {
    expect($('a[href^="/topics"]')).toHaveLength(0);
    expect($zh('a[href^="/zh/topics"]')).toHaveLength(0);
  });
});
