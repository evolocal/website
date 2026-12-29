import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const SCAN_DIRS = ["src", "tests", "scripts", "worker", "supabase/functions"] as const;
const EXCLUDED_DIRS = new Set([
  "node_modules",
  ".next",
  "out",
  ".static-stage",
  ".cloudflare",
  "_inferyard",
  "drizzle",
]);
const EXCLUDED_FILES = new Set(["next-env.d.ts"]);
const TS_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"]);

export interface CommentHit {
  line: number;
  start: number;
  end: number;
}

function scriptKindFor(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

export function findTsComments(filePath: string, source: string): CommentHit[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(filePath),
  );
  const hits: CommentHit[] = [];
  const seenStarts = new Set<number>();

  const scanTrivia = (fullStart: number, tokenStart: number) => {
    if (tokenStart <= fullStart) return;
    const trivia = source.slice(fullStart, tokenStart);
    const scanner = ts.createScanner(
      ts.ScriptTarget.Latest,
      false,
      ts.LanguageVariant.Standard,
      trivia,
    );
    let token = scanner.scan();
    while (token !== ts.SyntaxKind.EndOfFileToken) {
      if (
        token === ts.SyntaxKind.SingleLineCommentTrivia ||
        token === ts.SyntaxKind.MultiLineCommentTrivia
      ) {
        const start = fullStart + scanner.getTokenPos();
        const end = fullStart + scanner.getTextPos();
        if (!seenStarts.has(start)) {
          seenStarts.add(start);
          const line = sourceFile.getLineAndCharacterOfPosition(start).line + 1;
          hits.push({ line, start, end });
        }
      }
      token = scanner.scan();
    }
  };

  const visit = (node: ts.Node) => {
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
      if (node.kind !== ts.SyntaxKind.JsxText) {
        scanTrivia(node.getFullStart(), node.getStart(sourceFile));
      }
      return;
    }
    for (const child of children) {
      visit(child);
    }
  };

  visit(sourceFile);
  return hits.sort((a, b) => a.start - b.start);
}

export function findCssComments(source: string): CommentHit[] {
  const hits: CommentHit[] = [];
  let i = 0;
  let line = 1;
  let quote: string | null = null;

  while (i < source.length) {
    const ch = source[i]!;
    if (quote !== null) {
      if (ch === "\\" && i + 1 < source.length) {
        if (source[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (ch === "\n") line += 1;
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }

    if (
      (ch === "u" || ch === "U") &&
      source.slice(i, i + 4).toLowerCase() === "url(" &&
      (i === 0 || !/[a-zA-Z0-9_-]/.test(source[i - 1]!))
    ) {
      i += 4;
      while (i < source.length && /[ \t\r\n\f]/.test(source[i]!)) {
        if (source[i] === "\n") line += 1;
        i += 1;
      }
      if (i < source.length && source[i] !== "'" && source[i] !== '"') {
        while (i < source.length && source[i] !== ")") {
          if (source[i] === "\\" && i + 1 < source.length) {
            if (source[i + 1] === "\n") line += 1;
            i += 2;
            continue;
          }
          if (source[i] === "\n") line += 1;
          i += 1;
        }
        if (i < source.length && source[i] === ")") i += 1;
      }
      continue;
    }

    if (ch === "/" && source[i + 1] === "*") {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") line += 1;
        i += 1;
      }
      if (i < source.length) i += 2;
      hits.push({ line: startLine, start, end: i });
      continue;
    }

    if (ch === "\n") line += 1;
    i += 1;
  }

  return hits;
}

export function findShellComments(source: string): CommentHit[] {
  const hits: CommentHit[] = [];
  let i = 0;
  let line = 1;

  if (source.startsWith("#!")) {
    const nl = source.indexOf("\n");
    if (nl === -1) return hits;
    i = nl + 1;
    line = 2;
  }

  let inSingle = false;
  let inDouble = false;
  let atTokenStart = true;

  while (i < source.length) {
    const ch = source[i]!;
    if (inSingle) {
      if (ch === "\n") line += 1;
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === "\\" && i + 1 < source.length) {
        if (source[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (ch === "\n") line += 1;
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (ch === "\\" && i + 1 < source.length) {
      if (source[i + 1] === "\n") line += 1;
      atTokenStart = false;
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      atTokenStart = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      atTokenStart = false;
      i += 1;
      continue;
    }
    if (ch === "#" && atTokenStart) {
      const start = i;
      const startLine = line;
      while (i < source.length && source[i] !== "\n") {
        i += 1;
      }
      hits.push({ line: startLine, start, end: i });
      continue;
    }
    if (ch === "\n") {
      line += 1;
      atTokenStart = true;
      i += 1;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r" || ";()&|{}".includes(ch)) {
      atTokenStart = true;
      i += 1;
      continue;
    }

    atTokenStart = false;
    i += 1;
  }

  return hits;
}

function collectSourceFiles(): { tsFiles: string[]; cssFiles: string[]; shFiles: string[] } {
  const tsFiles: string[] = [];
  const cssFiles: string[] = [];
  const shFiles: string[] = [];

  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!entry.isFile() || EXCLUDED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (TS_EXTENSIONS.has(ext)) tsFiles.push(fullPath);
      else if (ext === ".css") cssFiles.push(fullPath);
      else if (ext === ".sh") shFiles.push(fullPath);
    }
  };

  for (const rel of SCAN_DIRS) {
    walk(path.join(ROOT, rel));
  }

  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.isFile() || EXCLUDED_FILES.has(entry.name)) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (TS_EXTENSIONS.has(ext)) {
      tsFiles.push(path.join(ROOT, entry.name));
    }
  }

  return {
    tsFiles: tsFiles.sort(),
    cssFiles: cssFiles.sort(),
    shFiles: shFiles.sort(),
  };
}

describe("zero-comment source code law", () => {
  it("lexer self-test catches synthetic TS, JSX, CSS, and shell comments while ignoring strings, JSX text, and shebangs", () => {
    const slash = "/";
    const star = "*";
    const tsSample = [
      "#!/usr/bin/env node",
      'const endpoint = "https://example.com/a/*b*/";',
      `${slash}${slash} single line comment`,
      `${slash}${star} multi line comment ${star}${slash}`,
      "export const ok = 1;",
    ].join("\n");
    expect(findTsComments("sample.ts", tsSample).map((h) => h.line)).toEqual([3, 4]);

    const jsxSample = [
      "export function Demo() {",
      `  return <div><p>don't visit https://example.com</p>{${slash}${star} jsx comment ${star}${slash}}</div>;`,
      "}",
    ].join("\n");
    expect(findTsComments("sample.tsx", jsxSample).map((h) => h.line)).toEqual([2]);

    const cssSample = [
      '.a { content: "/* not a comment */"; background: url(https://example.com/a); }',
      `${slash}${star} css comment ${star}${slash}`,
      ".b { color: var(--ink); }",
    ].join("\n");
    expect(findCssComments(cssSample).map((h) => h.line)).toEqual([2]);

    const shSample = [
      "#!/bin/sh",
      'echo "https://example.com/#frag" $#',
      "# shell comment",
      "exit 0",
    ].join("\n");
    expect(findShellComments(shSample).map((h) => h.line)).toEqual([3]);
  });

  it("contains zero comments across all TypeScript, JavaScript, CSS, and Shell source files", () => {
    const { tsFiles, cssFiles, shFiles } = collectSourceFiles();
    expect(tsFiles.length).toBeGreaterThan(50);
    expect(cssFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];

    for (const filePath of tsFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const source = readFileSync(filePath, "utf8");
      for (const hit of findTsComments(filePath, source)) {
        violations.push(`${rel}:${hit.line}`);
      }
    }

    for (const filePath of cssFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const source = readFileSync(filePath, "utf8");
      for (const hit of findCssComments(source)) {
        violations.push(`${rel}:${hit.line}`);
      }
    }

    for (const filePath of shFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const source = readFileSync(filePath, "utf8");
      for (const hit of findShellComments(source)) {
        violations.push(`${rel}:${hit.line}`);
      }
    }

    expect(violations).toEqual([]);
  }, 20_000);
});
