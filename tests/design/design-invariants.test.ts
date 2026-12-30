import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");
const GLOBALS_CSS_PATH = path.join(SRC_DIR, "app", "globals.css");

const ALLOWED_CIRCULAR_CSS_FILES = new Set([
  "src/components/site/benchmarks-frontier-nodes.css",
]);

const ALLOWED_CIRCULAR_DOT_FILES = new Set([
  "src/components/admin/views/feedback-list-item.tsx",
  "src/components/site/benchmarks-cells.tsx",
  "src/components/site/benchmarks-memory-override-badge.tsx",
  "src/components/site/benchmarks-summary.tsx",
  "src/components/site/benchmarks-tuning-badge.tsx",
  "src/components/site/community-tool-spotlight.tsx",
  "src/components/site/filters.tsx",
  "src/components/ui/dropdown-select.tsx",
  "src/components/ui/status-select.tsx",
  "src/components/ui/tab-bar.tsx",
  "src/views/tool-detail-page.tsx",
]);

const THEME_TOGGLE_FILE = "src/components/theme-toggle.tsx";

const REQUIRED_THEME_VARS = [
  "--paper",
  "--paper-warm",
  "--paper-green",
  "--ink",
  "--ink-2",
  "--ink-3",
  "--seal",
  "--seal-pale",
  "--seal-tint",
  "--bar",
  "--bar-fg",
  "--bar-muted",
  "--rule",
  "--rule-strong",
  "--amber",
  "--red",
  "--red-tint",
  "--selection",
] as const;

function walkFiles(dir: string, exts: ReadonlySet<string>): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, exts));
    } else if (entry.isFile() && exts.has(path.extname(entry.name).toLowerCase())) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function collectUiTsxFiles(): string[] {
  return [
    ...walkFiles(path.join(SRC_DIR, "components"), new Set([".tsx"])),
    ...walkFiles(path.join(SRC_DIR, "views"), new Set([".tsx"])),
    ...walkFiles(path.join(SRC_DIR, "app"), new Set([".tsx"])),
  ].sort();
}

function parseBlockVars(css: string, selectorRe: RegExp): Set<string> {
  const vars = new Set<string>();
  for (const match of css.matchAll(selectorRe)) {
    const body = match[1] ?? "";
    for (const decl of body.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
      vars.add(decl[1]!);
    }
  }
  return vars;
}

describe("editorial design system invariants", () => {
  const uiTsxFiles = collectUiTsxFiles();
  const cssFiles = walkFiles(SRC_DIR, new Set([".css"]));

  it("contains zero hardcoded black or white hex/rgba literals in UI TSX and CSS files", () => {
    const literalBwHexRe = /(?:#000000|#000|#ffffff|#fff)(?![0-9a-fA-F])/i;
    const literalBwRgbRe = /rgba?\(\s*(?:0\s*,\s*0\s*,\s*0|255\s*,\s*255\s*,\s*255)(?:\s*,|\s*\))/i;
    const violations: string[] = [];

    for (const filePath of uiTsxFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (literalBwHexRe.test(line)) {
          violations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    for (const filePath of cssFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (literalBwHexRe.test(line) || literalBwRgbRe.test(line)) {
          violations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("contains zero box-shadow or backdrop-filter in UI TSX and CSS", () => {
    const shadowUtilityRe = /(?:^|[\s"'`{,(])(?:[a-z0-9[\]@:_-]+:)*shadow(?:-|[[\]])/;
    const tsxViolations: string[] = [];

    for (const filePath of uiTsxFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (shadowUtilityRe.test(line)) {
          tsxViolations.push(`${rel}:${idx + 1}`);
        }
      });
    }
    expect(tsxViolations).toEqual([]);

    const cssViolations: string[] = [];

    for (const filePath of cssFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const css = readFileSync(filePath, "utf8");
      for (const match of css.matchAll(/box-shadow\s*:\s*([^;{}]+);/gi)) {
        const value = match[1]!.trim();
        if (value === "none") continue;
        cssViolations.push(`${rel} -> box-shadow: ${value}`);
      }
      for (const match of css.matchAll(/(?:-webkit-)?backdrop-filter\s*:\s*([^;{}]+);/gi)) {
        const value = match[1]!.trim();
        if (value === "none") continue;
        cssViolations.push(`${rel} -> backdrop-filter: ${value}`);
      }
    }

    expect(cssViolations).toEqual([]);
  });

  it("contains zero decorative non-seal @keyframes in CSS", () => {
    const violations: string[] = [];

    for (const filePath of cssFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const css = readFileSync(filePath, "utf8");
      for (const match of css.matchAll(/@keyframes\s+([a-zA-Z0-9_-]+)/g)) {
        const name = match[1]!;
        if (name !== "stamp-turn") {
          violations.push(`${rel} -> @keyframes ${name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("contains zero italic utilities in UI TSX and forces upright font-style in globals.css", () => {
    const italicUtilityRe = /(?:^|[\s"'`{,(])(?:[a-z0-9[\]@:_-]+:)*italic(?=[\s"'`},)]|$)/;
    const violations: string[] = [];

    for (const filePath of uiTsxFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (italicUtilityRe.test(line)) {
          violations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    expect(violations).toEqual([]);

    const globalsCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    expect(globalsCss).toMatch(
      /em,\s*i,\s*cite,\s*var,\s*address,\s*dfn\s*\{\s*font-style:\s*normal;\s*\}/,
    );

    const cssItalicViolations: string[] = [];
    for (const filePath of cssFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const css = readFileSync(filePath, "utf8");
      if (/font-style\s*:\s*(?:italic|oblique)/i.test(css)) {
        cssItalicViolations.push(rel);
      }
    }
    expect(cssItalicViolations).toEqual([]);
  });

  it("enforces square corners across src/ TSX and CSS except explicitly allowlisted circular markers", () => {
    const allSrcFiles = walkFiles(SRC_DIR, new Set([".ts", ".tsx"]));
    const roundedTokenRe = /(?:^|[\s"'`{,(])((?:[a-z0-9[\]@:_-]+:)*rounded-[a-z0-9[\]-]+)/g;
    const violations: string[] = [];

    for (const filePath of allSrcFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        for (const match of line.matchAll(roundedTokenRe)) {
          const token = match[1]!;
          if (token.endsWith("rounded-none")) continue;
          if (token.endsWith("rounded-full")) {
            if (rel === THEME_TOGGLE_FILE && line.includes("h-11 w-11")) continue;
            if (ALLOWED_CIRCULAR_DOT_FILES.has(rel) && line.includes("h-[7px] w-[7px]")) continue;
          }
          violations.push(`${rel}:${idx + 1} -> ${token}`);
        }
      });
    }

    const cssRadiusViolations: string[] = [];
    for (const filePath of cssFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const css = readFileSync(filePath, "utf8");
      for (const match of css.matchAll(/border-radius\s*:\s*([^;{}]+);/gi)) {
        const value = match[1]!.trim();
        if (value === "0" || value === "0px" || value === "inherit") continue;
        if (
          (value === "9999px" || value === "999px" || value === "50%") &&
          ALLOWED_CIRCULAR_CSS_FILES.has(rel)
        ) {
          continue;
        }
        cssRadiusViolations.push(`${rel} -> border-radius: ${value}`);
      }
    }

    expect(violations).toEqual([]);
    expect(cssRadiusViolations).toEqual([]);

    const stampSource = readFileSync(
      path.join(SRC_DIR, "components", "ui", "stamp.tsx"),
      "utf8",
    );
    expect(stampSource).toContain("<circle");
  });

  it("forbids decorative stacked eyebrow .token-label paragraphs directly above headings", () => {
    const eyebrowRe = /<p\s+className="[^"]*\btoken-label\b[^"]*"[^>]*>[\s\S]*?<\/p>\s*<h[123]\b/g;
    const violations: string[] = [];

    for (const filePath of uiTsxFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const source = readFileSync(filePath, "utf8");
      if (eyebrowRe.test(source)) {
        violations.push(rel);
      }
      eyebrowRe.lastIndex = 0;
    }

    expect(violations).toEqual([]);
  });

  it("keeps public copy free of prohibited manual sign-off claims", () => {
    const forbiddenCopyRe = /人工签审|人工审核|审核人|签字人/;
    const allSrcFiles = walkFiles(SRC_DIR, new Set([".ts", ".tsx"]));
    const violations: string[] = [];

    for (const filePath of allSrcFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = readFileSync(filePath, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (forbiddenCopyRe.test(line)) {
          violations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("drives light and dark themes strictly through paired CSS variables in globals.css", () => {
    const globalsCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    expect(globalsCss).toContain("@custom-variant dark");

    const rootVars = parseBlockVars(globalsCss, /:root\s*\{([\s\S]*?)\}/g);
    const darkVars = parseBlockVars(globalsCss, /\.dark\s*\{([\s\S]*?)\}/g);

    for (const token of REQUIRED_THEME_VARS) {
      expect(rootVars.has(token), `:root missing ${token}`).toBe(true);
      expect(darkVars.has(token), `.dark missing ${token}`).toBe(true);
    }

    const darkHardcodedColorRe = /dark:(?:bg|text|border)-\[#[0-9a-fA-F]{3,8}\]/;
    const violations: string[] = [];
    for (const filePath of uiTsxFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const source = readFileSync(filePath, "utf8");
      if (darkHardcodedColorRe.test(source)) {
        violations.push(rel);
      }
    }
    expect(violations).toEqual([]);
  });
});
