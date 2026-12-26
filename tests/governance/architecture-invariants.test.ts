import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  CACHE_STRIP_TARGET_FILES,
  stripUseCacheFromSource,
} from "../../scripts/build-static";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");
const BASELINE_PATH = path.join(ROOT, "tests", "governance", "file-size-baseline.json");
const MAX_LINES = 500;
const SIZE_SCAN_DIRS = ["src", "worker", "scripts", "supabase/functions", "tests"] as const;
const SIZE_SCAN_EXTS = new Set([".ts", ".tsx", ".js", ".mjs", ".css"]);
const LOCALE_AGNOSTIC_SITE_PAGES = new Set(["auth/callback/page.tsx"]);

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

function collectPages(dir: string): string[] {
  return walkFiles(dir, new Set([".tsx"]))
    .filter((filePath) => path.basename(filePath) === "page.tsx")
    .map((filePath) => path.relative(dir, filePath).replaceAll("\\", "/"))
    .sort();
}

function countLines(filePath: string): number {
  const content = readFileSync(filePath, "utf8");
  if (content.length === 0) return 0;
  const trimmed = content.endsWith("\n") ? content.slice(0, -1) : content;
  return trimmed.split("\n").length;
}

function hasCallNamed(node: ts.Node, targetName: string): boolean {
  let found = false;
  const visit = (cur: ts.Node) => {
    if (found) return;
    if (
      ts.isCallExpression(cur) &&
      ts.isIdentifier(cur.expression) &&
      cur.expression.text === targetName
    ) {
      found = true;
      return;
    }
    ts.forEachChild(cur, visit);
  };
  visit(node);
  return found;
}

describe("architecture and security invariants", () => {
  it("guards all admin pages via AdminGate console layout or requireAdmin and authenticates admin-api before dispatch", () => {
    const consoleLayout = readFileSync(
      path.join(SRC_DIR, "app", "admin", "(console)", "layout.tsx"),
      "utf8",
    );
    expect(consoleLayout).toContain("<AdminGate>");

    const adminPages = walkFiles(path.join(SRC_DIR, "app", "admin"), new Set([".tsx"])).filter(
      (filePath) => path.basename(filePath) === "page.tsx",
    );
    expect(adminPages.length).toBeGreaterThan(0);

    for (const filePath of adminPages) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      if (rel === "src/app/admin/login/page.tsx") continue;
      if (rel.startsWith("src/app/admin/(console)/")) continue;
      const source = readFileSync(filePath, "utf8");
      expect(source, `${rel} outside (console) must call requireAdmin(`).toContain("requireAdmin(");
    }

    const adminTsFiles = walkFiles(
      path.join(SRC_DIR, "app", "admin"),
      new Set([".ts", ".tsx"]),
    );
    for (const filePath of adminTsFiles) {
      const source = readFileSync(filePath, "utf8");
      if (!/["']use server["']/.test(source)) continue;
      const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true);
      for (const stmt of sf.statements) {
        if (
          ts.isFunctionDeclaration(stmt) &&
          stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
          stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
        ) {
          expect(
            hasCallNamed(stmt, "requireAdmin"),
            `${path.relative(ROOT, filePath)} exported action ${stmt.name?.text ?? "<anon>"} must call requireAdmin()`,
          ).toBe(true);
        }
      }
    }

    const adminApiEntry = readFileSync(
      path.join(ROOT, "supabase", "functions", "admin-api", "index.ts"),
      "utf8",
    );
    const authIdx = adminApiEntry.indexOf("authenticateGitHubUser(");
    const allowlistIdx = adminApiEntry.indexOf('"admin_github_accounts"');
    const dispatchIdx = adminApiEntry.indexOf("dispatchAdminAction(");
    expect(authIdx).toBeGreaterThan(-1);
    expect(allowlistIdx).toBeGreaterThan(authIdx);
    expect(dispatchIdx).toBeGreaterThan(allowlistIdx);
  });

  it("never calls connection() inside generateMetadata in src/app/**", () => {
    const appFiles = walkFiles(path.join(SRC_DIR, "app"), new Set([".ts", ".tsx"]));
    const violations: string[] = [];

    for (const filePath of appFiles) {
      const source = readFileSync(filePath, "utf8");
      if (!source.includes("generateMetadata")) continue;
      const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (ts.isFunctionDeclaration(node) && node.name?.text === "generateMetadata") {
          if (hasCallNamed(node, "connection")) {
            violations.push(path.relative(ROOT, filePath));
          }
        }
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === "generateMetadata" &&
          node.initializer
        ) {
          if (hasCallNamed(node.initializer, "connection")) {
            violations.push(path.relative(ROOT, filePath));
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(violations).toEqual([]);
  });

  it("enables RLS on every pgTable() declaration in src/db/schema.ts", () => {
    const schemaPath = path.join(SRC_DIR, "db", "schema.ts");
    const source = readFileSync(schemaPath, "utf8");
    const sf = ts.createSourceFile(schemaPath, source, ts.ScriptTarget.Latest, true);

    let tableCount = 0;
    const unguardedTables: string[] = [];

    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "pgTable"
      ) {
        tableCount += 1;
        const firstArg = node.arguments[0];
        const tableName =
          firstArg && ts.isStringLiteral(firstArg) ? firstArg.text : `pgTable@${node.pos}`;
        const parent = node.parent;
        const hasEnableRls =
          ts.isPropertyAccessExpression(parent) &&
          parent.name.text === "enableRLS" &&
          ts.isCallExpression(parent.parent);
        if (!hasEnableRls) {
          unguardedTables.push(tableName);
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sf);
    expect(tableCount).toBeGreaterThanOrEqual(8);
    expect(unguardedTables).toEqual([]);
  });

  it("enforces STATIC_EXPORT pool max=1 and safety timeouts in src/db/client.ts", () => {
    const clientSource = readFileSync(path.join(SRC_DIR, "db", "client.ts"), "utf8");
    expect(clientSource).toMatch(/process\.env\.STATIC_EXPORT\s*===\s*["']1["']/);
    expect(clientSource).toMatch(/isStaticExport\s*\?\s*1\s*:/);
    expect(clientSource).toContain("statement_timeout:");
    expect(clientSource).toContain("lock_timeout:");
    expect(clientSource).toContain("idle_in_transaction_session_timeout:");
    expect(clientSource).toContain("connectionTimeoutMillis:");
  });

  it("strips all cache directives cleanly from every use-cache module during static export", () => {
    const allSrcTs = walkFiles(SRC_DIR, new Set([".ts", ".tsx"]));
    const actualUseCacheFiles = allSrcTs
      .filter((filePath) => /["']use cache["']/.test(readFileSync(filePath, "utf8")))
      .map((filePath) => path.relative(ROOT, filePath).replaceAll("\\", "/"))
      .sort();

    expect(actualUseCacheFiles).toEqual([...CACHE_STRIP_TARGET_FILES].sort());

    for (const relPath of CACHE_STRIP_TARGET_FILES) {
      const original = readFileSync(path.join(ROOT, relPath), "utf8");
      const stripped = stripUseCacheFromSource(original);
      expect(stripped, `${relPath} still contains use cache`).not.toMatch(/["']use cache["']/);
      expect(stripped, `${relPath} still contains cacheLife(`).not.toContain("cacheLife(");
      expect(stripped, `${relPath} still contains cacheTag(`).not.toContain("cacheTag(");
      expect(stripped, `${relPath} still imports next/cache`).not.toContain("next/cache");
    }
  });

  it("maintains 1:1 bilingual route parity between EN and ZH public pages", () => {
    const enLanding = collectPages(path.join(SRC_DIR, "app", "(landing)"));
    const zhLanding = collectPages(path.join(SRC_DIR, "app", "zh", "(landing)"));
    expect(zhLanding).toEqual(enLanding);

    const enSite = collectPages(path.join(SRC_DIR, "app", "(site)")).filter(
      (rel) => !LOCALE_AGNOSTIC_SITE_PAGES.has(rel),
    );
    const zhSite = collectPages(path.join(SRC_DIR, "app", "zh", "(site)"));
    expect(zhSite).toEqual(enSite);
    expect(enSite.length).toBeGreaterThanOrEqual(10);
  });

  it("enforces the 500-line file-size budget and monotonically shrinking baseline ratchet", () => {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<string, number>;
    const allFiles = SIZE_SCAN_DIRS.flatMap((dir) =>
      walkFiles(path.join(ROOT, dir), SIZE_SCAN_EXTS),
    );

    const overBudget: string[] = [];
    const regressedBaseline: string[] = [];
    const staleBaseline: string[] = [];

    const actualLineCounts = new Map<string, number>();
    for (const filePath of allFiles) {
      const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
      const lines = countLines(filePath);
      actualLineCounts.set(rel, lines);

      if (Object.hasOwn(baseline, rel)) {
        const cap = baseline[rel]!;
        if (lines > cap) {
          regressedBaseline.push(`${rel}: ${lines} > baseline ${cap}`);
        } else if (lines <= MAX_LINES) {
          staleBaseline.push(`${rel}: ${lines} <= ${MAX_LINES} (remove from baseline)`);
        }
      } else if (lines > MAX_LINES) {
        overBudget.push(`${rel}: ${lines} > ${MAX_LINES}`);
      }
    }

    for (const rel of Object.keys(baseline)) {
      if (!actualLineCounts.has(rel)) {
        staleBaseline.push(`${rel}: file no longer exists (remove from baseline)`);
      }
    }

    expect(overBudget).toEqual([]);
    expect(regressedBaseline).toEqual([]);
    expect(staleBaseline).toEqual([]);
  });
});
