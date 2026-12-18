import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  BRAND_LOGO_ASSETS,
  BRAND_LOGO_HEIGHT,
  BRAND_LOGO_WIDTH,
  BrandLogo,
} from "@/components/ui/brand-logo";
import { SHARE_CARD_IMAGE_URL, shareCardImages } from "@/lib/site";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const APP_DIR = path.resolve(process.cwd(), "src/app");
const VIEWS_DIR = path.resolve(process.cwd(), "src/views");

function walkTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsxFiles(fullPath));
    } else if (entry.name.endsWith(".tsx")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function extractOpenGraphBlocks(source: string): string[] {
  const blocks: string[] = [];
  for (const match of source.matchAll(/\bopenGraph\s*:\s*\{/g)) {
    const start = match.index + match[0].length - 1;
    let depth = 0;
    let end = -1;
    for (let i = start; i < source.length; i++) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end > start) blocks.push(source.slice(start, end));
  }
  return blocks;
}

describe("社媒分享卡片", () => {
  it("分享卡片统一使用寄居蟹吉祥物标志", () => {
    expect(SHARE_CARD_IMAGE_URL).toBe("/images/brand/evolocal-avatar-light.png");
    const png = readFileSync(path.join(PUBLIC_DIR, SHARE_CARD_IMAGE_URL));
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    expect(shareCardImages()).toEqual([
      { url: SHARE_CARD_IMAGE_URL, width: 1024, height: 1024, alt: "EvoLocal Lab" },
    ]);
  });

  it("每个声明 openGraph 的页面都带分享卡片图", () => {
    const files = [...walkTsxFiles(APP_DIR), ...walkTsxFiles(VIEWS_DIR)].filter((file) =>
      /\bopenGraph\s*:\s*\{/.test(readFileSync(file, "utf8")),
    );

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const blocks = extractOpenGraphBlocks(source);
      expect(blocks.length, `${file} 未解析出 openGraph 块`).toBeGreaterThan(0);
      const isViewFile = file.startsWith(`${VIEWS_DIR}${path.sep}`);
      for (const block of blocks) {
        expect(block, `${file} 缺少 openGraph.images`).toMatch(/\bimages\s*:/);
        if (isViewFile) {
          expect(block, `${file} 应通过 shareCardImages() 声明分享卡片图`).toMatch(
            /\bimages\s*:\s*shareCardImages\(/,
          );
        }
      }
    }
  });
});

describe("BrandLogo 动图品牌标志", () => {
  it("浅色与深色双版 WebP 与 GIF 均为有效循环动图资源", () => {
    for (const theme of ["light", "dark"] as const) {
      const webpBuf = readFileSync(path.join(PUBLIC_DIR, BRAND_LOGO_ASSETS[theme].webp));
      expect(webpBuf.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(webpBuf.subarray(8, 12).toString("ascii")).toBe("WEBP");
      expect(webpBuf.includes(Buffer.from("ANIM"))).toBe(true);
      expect(webpBuf.includes(Buffer.from("ANMF"))).toBe(true);

      const gifBuf = readFileSync(path.join(PUBLIC_DIR, BRAND_LOGO_ASSETS[theme].gif));
      expect(gifBuf.subarray(0, 6).toString("ascii")).toBe("GIF89a");
      expect(gifBuf.includes(Buffer.from("NETSCAPE2.0"))).toBe(true);
    }
  });

  it("V1-D 吉祥物 Favicon 与 1:1 社区标志资产完整且格式有效", () => {
    const iconSvg = readFileSync(path.join(APP_DIR, "icon.svg"), "utf8");
    expect(iconSvg).toContain('viewBox="0 0 64 64"');
    expect(iconSvg).toContain("prefers-color-scheme: dark");
    expect(iconSvg).toContain("#5053a8");
    expect(iconSvg).toContain("#b9bbf0");

    const faviconIco = readFileSync(path.join(APP_DIR, "favicon.ico"));
    expect(faviconIco.subarray(0, 4)).toEqual(Buffer.from([0x00, 0x00, 0x01, 0x00]));

    for (const [relPath, expectedSize] of [
      [path.join(APP_DIR, "apple-icon.png"), 180],
      [path.join(PUBLIC_DIR, "images/brand/evolocal-mark-512.png"), 512],
      [path.join(PUBLIC_DIR, "images/brand/evolocal-avatar-light.png"), 1024],
      [path.join(PUBLIC_DIR, "images/brand/evolocal-avatar-dark.png"), 1024],
    ] as const) {
      const png = readFileSync(relPath);
      expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      expect(png.readUInt32BE(16)).toBe(expectedSize);
      expect(png.readUInt32BE(20)).toBe(expectedSize);
    }

    for (const svgName of [
      "evolocal-mark.svg",
      "evolocal-mark-light.svg",
      "evolocal-mark-dark.svg",
      "evolocal-mark-mono.svg",
    ]) {
      const svg = readFileSync(path.join(PUBLIC_DIR, "images/brand", svgName), "utf8");
      expect(svg).toContain('viewBox="0 0 64 64"');
    }
  });

  it("同时输出亮暗双主题 picture，且无障碍属性不重复播报", () => {
    const $deco = load(renderToStaticMarkup(createElement(BrandLogo)));
    expect($deco("span").first().attr("aria-hidden")).toBe("true");
    expect($deco("picture")).toHaveLength(2);
    expect($deco(`source[srcset="${BRAND_LOGO_ASSETS.light.webp}"][type="image/webp"]`)).toHaveLength(1);
    expect($deco(`source[srcset="${BRAND_LOGO_ASSETS.dark.webp}"][type="image/webp"]`)).toHaveLength(1);
    expect($deco(`img[src="${BRAND_LOGO_ASSETS.light.gif}"]`)).toHaveLength(1);
    expect($deco(`img[src="${BRAND_LOGO_ASSETS.dark.gif}"]`)).toHaveLength(1);
    $deco("img").each((_, el) => {
      expect($deco(el).attr("width")).toBe(String(BRAND_LOGO_WIDTH));
      expect($deco(el).attr("height")).toBe(String(BRAND_LOGO_HEIGHT));
      expect($deco(el).attr("alt")).toBe("");
    });

    const $labeled = load(renderToStaticMarkup(createElement(BrandLogo, { alt: "EvoLocal Lab" })));
    expect($labeled("span").first().attr("role")).toBe("img");
    expect($labeled("span").first().attr("aria-label")).toBe("EvoLocal Lab");
    expect($labeled("span").first().attr("aria-hidden")).toBeUndefined();
  });

  it("页头与页脚使用动图 Logo 替代旧字标且保留可访问链接标签", () => {
    for (const component of [SiteHeader, SiteFooter]) {
      const $ = load(renderToStaticMarkup(createElement(component)));
      const brandLink = $('a[href="/"][aria-label*="EvoLocal Lab"]');
      expect(brandLink).toHaveLength(1);
      expect(brandLink.find("picture")).toHaveLength(2);
      expect(brandLink.find("svg")).toHaveLength(0);
    }
  });
});
