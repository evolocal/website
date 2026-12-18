import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { cn } from "@/lib/utils";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");
const SPACING_CSS_PATH = path.join(SRC_DIR, "app", "spacing.css");
const GLOBALS_CSS_PATH = path.join(SRC_DIR, "app", "globals.css");

function walkFiles(dir: string, extensions: readonly string[]): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, extensions));
    } else if (extensions.some((ext) => fullPath.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parseRootTokens(css: string): {
  base: Record<string, string>;
  mediaBlocks: Array<{ condition: string; tokens: Record<string, string> }>;
  themeInline: Record<string, string>;
} {
  const clean = stripCssComments(css);
  const base: Record<string, string> = {};
  const mediaBlocks: Array<{ condition: string; tokens: Record<string, string> }> = [];
  const themeInline: Record<string, string> = {};

  const parseDecls = (body: string): Record<string, string> => {
    const map: Record<string, string> = {};
    for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      map[match[1]!] = match[2]!.trim();
    }
    return map;
  };

  // Extract @media (...) { :root { ... } }
  let remainder = clean.replace(/@media\s*([^{]+)\{([\s\S]*?)\}\s*\}/g, (_m, cond: string, inner: string) => {
    const rootMatch = inner.match(/:root\s*\{([\s\S]*)/);
    if (rootMatch) {
      mediaBlocks.push({ condition: cond.trim(), tokens: parseDecls(rootMatch[1]!) });
    }
    return "";
  });

  // Extract @theme inline { ... }
  remainder = remainder.replace(/@theme\s+inline\s*\{([\s\S]*?)\}/g, (_m, inner: string) => {
    Object.assign(themeInline, parseDecls(inner));
    return "";
  });

  // Extract base :root { ... }
  for (const match of remainder.matchAll(/:root\s*\{([\s\S]*?)\}/g)) {
    Object.assign(base, parseDecls(match[1]!));
  }

  return { base, mediaBlocks, themeInline };
}

function resolvePx(expr: string, tokens: Record<string, string>, depth = 0): number {
  if (depth > 16) throw new Error(`Circular CSS variable reference in "${expr}"`);
  const trimmed = expr.trim();

  if (/^0(?:px|rem)?$/.test(trimmed)) return 0;

  const pxMatch = /^(-?\d*\.?\d+)px$/.exec(trimmed);
  if (pxMatch) return Number(pxMatch[1]);

  const remMatch = /^(-?\d*\.?\d+)rem$/.exec(trimmed);
  if (remMatch) return Number(remMatch[1]) * 16;

  const varMatch = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(trimmed);
  if (varMatch) {
    const target = tokens[varMatch[1]!];
    if (target === undefined) {
      throw new Error(`Undefined CSS custom property: ${varMatch[1]}`);
    }
    return resolvePx(target, tokens, depth + 1);
  }

  const calcMatch = /^calc\((.+)\)$/i.exec(trimmed);
  if (calcMatch) {
    const parts = calcMatch[1]!.split(/\s*\+\s*/);
    if (parts.length > 1) {
      return parts.reduce((sum, part) => sum + resolvePx(part, tokens, depth + 1), 0);
    }
  }

  throw new Error(`Unsupported spacing expression: "${expr}"`);
}

function isExactMultipleOf4(px: number): boolean {
  return Number.isFinite(px) && Math.abs(px - Math.round(px)) < 1e-6 && Math.round(px) % 4 === 0;
}

describe("Gestalt 4px spacing token system", () => {
  const spacingCss = readFileSync(SPACING_CSS_PATH, "utf8");
  const { base, mediaBlocks, themeInline } = parseRootTokens(spacingCss);

  it("defines all primitive, semantic, and responsive spacing tokens as exact multiples of 4px", () => {
    const spaceEntries = Object.entries(base).filter(([name]) => name.startsWith("--space-"));
    expect(spaceEntries.length).toBeGreaterThanOrEqual(40);

    for (const [name, raw] of spaceEntries) {
      const px = resolvePx(raw, base);
      expect(px, `${name} (${raw})`).toBeGreaterThanOrEqual(0);
      expect(isExactMultipleOf4(px), `${name} resolved to ${px}px, expected multiple of 4px`).toBe(true);
    }

    for (const layoutKey of [
      "--layout-container",
      "--layout-nav-height",
      "--layout-sticky-top",
      "--layout-bottom-bar-height",
    ]) {
      expect(base[layoutKey], `missing ${layoutKey}`).toBeDefined();
      const px = resolvePx(base[layoutKey]!, base);
      expect(isExactMultipleOf4(px), `${layoutKey} resolved to ${px}px, expected multiple of 4px`).toBe(true);
    }

    expect(resolvePx(base["--layout-container"]!, base)).toBe(1440);
    expect(resolvePx(base["--space-inset-page-x"]!, base)).toBe(16);

    const mediaByCondition = new Map(mediaBlocks.map((b) => [b.condition, b.tokens]));
    const tabletTokens = { ...base, ...mediaByCondition.get("(min-width: 40rem)") };
    const desktopTokens = { ...tabletTokens, ...mediaByCondition.get("(min-width: 60rem)") };
    expect(resolvePx(tabletTokens["--space-inset-page-x"]!, tabletTokens)).toBe(24);
    expect(resolvePx(desktopTokens["--space-inset-page-x"]!, desktopTokens)).toBe(64);

    expect(mediaBlocks.length).toBeGreaterThanOrEqual(3);
    for (const block of mediaBlocks) {
      const merged = { ...base, ...block.tokens };
      for (const [name, raw] of Object.entries(block.tokens)) {
        const px = resolvePx(raw, merged);
        expect(
          isExactMultipleOf4(px),
          `@media ${block.condition} ${name} resolved to ${px}px, expected multiple of 4px`,
        ).toBe(true);
      }
    }

    const expectedThemeSpacing = Object.keys(base)
      .filter((k) => k.startsWith("--space-rel-") || k.startsWith("--space-inset-"))
      .map((k) => k.replace(/^--space-/, "--spacing-"));
    for (const themeKey of expectedThemeSpacing) {
      expect(themeInline[themeKey], `missing @theme inline token ${themeKey}`).toBeDefined();
    }
  });

  it("enforces strict monotonicity across Gestalt Proximity tokens", () => {
    const proximityOrder = [
      "--space-rel-atomic",
      "--space-rel-tight",
      "--space-rel-group",
      "--space-rel-cluster",
      "--space-rel-block",
      "--space-rel-section",
      "--space-rel-split",
      "--space-rel-chapter",
      "--space-rel-band",
    ] as const;

    const values = proximityOrder.map((name) => resolvePx(base[name]!, base));
    for (let i = 1; i < values.length; i += 1) {
      expect(
        values[i],
        `${proximityOrder[i]} (${values[i]}px) must be > ${proximityOrder[i - 1]} (${values[i - 1]}px)`,
      ).toBeGreaterThan(values[i - 1]!);
    }
  });

  it("enforces Gestalt Common Region nested containment invariants across all breakpoints", () => {
    const mediaByCondition = new Map(mediaBlocks.map((b) => [b.condition, b.tokens]));
    const stages: Array<{ name: string; tokens: Record<string, string> }> = [
      { name: "mobile (<40rem)", tokens: base },
      { name: "tablet (40rem..60rem)", tokens: { ...base, ...mediaByCondition.get("(min-width: 40rem)") } },
      {
        name: "desktop (>=60rem)",
        tokens: {
          ...base,
          ...mediaByCondition.get("(min-width: 40rem)"),
          ...mediaByCondition.get("(min-width: 60rem)"),
        },
      },
    ];

    for (const stage of stages) {
      const px = (name: string) => resolvePx(stage.tokens[name]!, stage.tokens);

      expect(px("--space-inset-page-x"), `${stage.name} L0 >= L1 plate`).toBeGreaterThanOrEqual(
        px("--space-inset-plate"),
      );
      expect(px("--space-inset-plate"), `${stage.name} L1 plate >= surface`).toBeGreaterThanOrEqual(
        px("--space-inset-surface"),
      );
      expect(px("--space-inset-surface"), `${stage.name} L1 surface >= surface-sm`).toBeGreaterThanOrEqual(
        px("--space-inset-surface-sm"),
      );
      expect(px("--space-inset-surface-sm"), `${stage.name} L1 surface-sm >= nested`).toBeGreaterThanOrEqual(
        px("--space-inset-nested"),
      );
      expect(px("--space-inset-nested"), `${stage.name} L2 nested >= nested-sm`).toBeGreaterThanOrEqual(
        px("--space-inset-nested-sm"),
      );
      expect(px("--space-inset-nested-sm"), `${stage.name} L2 nested-sm >= control-y`).toBeGreaterThanOrEqual(
        px("--space-inset-control-y"),
      );
      expect(px("--space-inset-control-y"), `${stage.name} L3 control-y >= micro-y`).toBeGreaterThanOrEqual(
        px("--space-inset-micro-y"),
      );
      expect(px("--space-inset-surface"), `${stage.name} surface >= rel-group`).toBeGreaterThanOrEqual(
        px("--space-rel-group"),
      );
    }

    const px = (name: string) => resolvePx(base[name]!, base);
    expect(px("--space-inset-control-x")).toBeGreaterThanOrEqual(px("--space-inset-control-compact-x"));
    expect(px("--space-inset-control-compact-x")).toBeGreaterThanOrEqual(px("--space-inset-control-y"));
    expect(px("--space-inset-micro-x")).toBeGreaterThanOrEqual(px("--space-inset-micro-tight-x"));
    expect(px("--space-inset-micro-tight-x")).toBeGreaterThanOrEqual(px("--space-inset-micro-y"));
    expect(px("--space-inset-row-y")).toBeGreaterThanOrEqual(px("--space-inset-row-compact-y"));
  });

  it("contains zero non-4px Tailwind spacing utilities across src/**/*.{ts,tsx}", () => {
    const tsFiles = walkFiles(SRC_DIR, [".ts", ".tsx"]);
    const tokenRe =
      /(?:^|[\s"'`{,(])((?:[a-z0-9[\]@:_-]+:)*-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|scroll-m|scroll-mx|scroll-my|scroll-mt|scroll-mr|scroll-mb|scroll-ml|scroll-p|scroll-px|scroll-py|scroll-pt|scroll-pr|scroll-pb|scroll-pl)-(?:\d+\.5|\[[^\]]+\]))(?=[\s"'`},)]|$)/g;

    const violations: string[] = [];

    for (const file of tsFiles) {
      const rel = path.relative(ROOT, file);
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, idx) => {
        for (const match of line.matchAll(tokenRe)) {
          const token = match[1]!;
          const arb = /\[([^\]]+)\]$/.exec(token);
          if (arb) {
            const inner = arb[1]!;
            const pxMatch = /^(-?\d*\.?\d+)px$/.exec(inner);
            if (pxMatch && isExactMultipleOf4(Math.abs(Number(pxMatch[1])))) continue;
            const remMatch = /^(-?\d*\.?\d+)rem$/.exec(inner);
            if (remMatch && isExactMultipleOf4(Math.abs(Number(remMatch[1]) * 16))) continue;
          }
          violations.push(`${rel}:${idx + 1} -> ${token}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("contains zero non-4px CSS spacing literals across src/**/*.css", () => {
    const cssFiles = walkFiles(SRC_DIR, [".css"]);
    const declRe =
      /(?:^|[;{}])\s*((?:padding|margin|scroll-margin|scroll-padding)(?:-(?:top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end))?|(?:row-|column-)?gap)\s*:\s*([^;{}]+)/gi;
    const lengthRe = /(-?\d*\.?\d+)(px|rem|em|vw|vh|svw|svh|lvw|lvh|dvw|dvh|vmin|vmax)\b/gi;

    const violations: string[] = [];

    for (const file of cssFiles) {
      const rel = path.relative(ROOT, file);
      const clean = stripCssComments(readFileSync(file, "utf8"));
      for (const match of clean.matchAll(declRe)) {
        const prop = match[1]!;
        const value = match[2]!.trim();
        for (const len of value.matchAll(lengthRe)) {
          const num = Number(len[1]);
          const unit = len[2]!.toLowerCase();
          if (num === 0) continue;
          if (unit === "px" && (Math.abs(num) === 1 || isExactMultipleOf4(Math.abs(num)))) continue;
          if (unit === "rem" && isExactMultipleOf4(Math.abs(num * 16))) continue;
          violations.push(`${rel} ${prop}: ${value} [offending: ${len[0]}]`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps globals.css under 500 lines, aligns blog-shell & spec-table, and supports tailwind-merge for semantic spacing utilities", () => {
    const globalsCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    const globalsLines = globalsCss.split("\n").length;
    expect(globalsLines).toBeLessThanOrEqual(500);
    expect(globalsCss).toMatch(/\.spec-table th,\s*\.spec-table td\s*\{[\s\S]*?vertical-align:\s*baseline;/);
    expect(globalsCss).toMatch(/\.spec-table th\[scope="row"\]\s*\{[\s\S]*?padding-left:\s*0;/);
    const blogLayoutCss = readFileSync(path.join(SRC_DIR, "components", "blog", "blog-layout.css"), "utf8");
    expect(blogLayoutCss).toMatch(/\.blog-shell\s*\{[\s\S]*?max-width:\s*var\(--layout-container\);/);
    expect(blogLayoutCss).toMatch(/\.blog-shell\s*\{[\s\S]*?padding:\s*var\(--space-inset-page-y\)\s+var\(--space-inset-page-x\)\s+0;/);
    expect(cn("px-inset-control-x", "px-4")).toBe("px-4");
    expect(cn("gap-rel-tight", "gap-rel-block")).toBe("gap-rel-block");
    expect(cn("py-inset-row-y", "py-2")).toBe("py-2");
  });
});
