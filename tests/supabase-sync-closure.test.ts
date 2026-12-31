import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  EDGE_FUNCTION_REGISTRY,
  resolveEdgeFunctionSourcePaths,
  type EdgeFunctionSlug,
} from "../scripts/lib/supabase-sync";
import { getLatestCommitMsBySlug } from "../scripts/verify-prod-sync";

const ROOT = process.cwd();
const FUNCTIONS_DIR = path.join(ROOT, "supabase", "functions");

function withTempDir<T>(prefix: string, run: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function ownTsFiles(slug: EdgeFunctionSlug): string[] {
  return readdirSync(path.join(FUNCTIONS_DIR, slug), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => `supabase/functions/${slug}/${entry.name}`)
    .sort();
}

function runGit(cwd: string, args: readonly string[], env?: Record<string, string>): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: env ? { ...process.env, ...env } : process.env,
  }).trim();
}

function commitAll(cwd: string, message: string, isoTime: string): void {
  runGit(cwd, ["add", "-A"]);
  runGit(
    cwd,
    ["-c", "user.name=Closure Test", "-c", "user.email=closure@example.com", "commit", "-q", "-m", message],
    { GIT_AUTHOR_DATE: isoTime, GIT_COMMITTER_DATE: isoTime },
  );
}

const REAL_SHARED_EXPECTATIONS: Record<
  EdgeFunctionSlug,
  { readonly included: readonly string[]; readonly excluded: readonly string[] }
> = {
  "admin-api": {
    included: [
      "supabase/functions/_shared/cors.ts",
      "supabase/functions/_shared/edge-auth.ts",
      "supabase/functions/_shared/logger.ts",
      "supabase/functions/_shared/contracts/feedback.ts",
    ],
    excluded: [
      "supabase/functions/_shared/contracts/svg.ts",
      "supabase/functions/_shared/contracts/submission-rules.ts",
      "supabase/functions/_shared/contracts/agent-metrics.ts",
    ],
  },
  "inferyard-feedback": {
    included: [
      "supabase/functions/_shared/cors.ts",
      "supabase/functions/_shared/edge-auth.ts",
      "supabase/functions/_shared/logger.ts",
      "supabase/functions/_shared/contracts/feedback.ts",
    ],
    excluded: [
      "supabase/functions/_shared/contracts/svg.ts",
      "supabase/functions/_shared/contracts/submission-rules.ts",
      "supabase/functions/_shared/contracts/agent-metrics.ts",
    ],
  },
  "inferyard-submit": {
    included: [
      "supabase/functions/_shared/cors.ts",
      "supabase/functions/_shared/edge-auth.ts",
      "supabase/functions/_shared/logger.ts",
      "supabase/functions/_shared/contracts/svg.ts",
      "supabase/functions/_shared/contracts/submission-rules.ts",
      "supabase/functions/_shared/contracts/agent-metrics.ts",
      "supabase/functions/_shared/contracts/launch-config.ts",
      "supabase/functions/_shared/contracts/launch-tuning.ts",
      "supabase/functions/_shared/contracts/hardware-spec.ts",
      "supabase/functions/_shared/contracts/model-security.ts",
      "supabase/functions/_shared/contracts/model-security-ref.ts",
    ],
    excluded: [
      "supabase/functions/_shared/contracts/feedback.ts",
      "supabase/functions/_shared/contracts/benchmark-projections.ts",
    ],
  },
  "public-benchmarks": {
    included: [
      "supabase/functions/_shared/logger.ts",
      "supabase/functions/_shared/contracts/submission-rules.ts",
      "supabase/functions/_shared/contracts/agent-metrics.ts",
      "supabase/functions/_shared/contracts/benchmark-projections.ts",
    ],
    excluded: [
      "supabase/functions/_shared/cors.ts",
      "supabase/functions/_shared/edge-auth.ts",
      "supabase/functions/_shared/contracts/svg.ts",
      "supabase/functions/_shared/contracts/feedback.ts",
    ],
  },
};

describe("Edge Function source closure", () => {
  it("scopes each registered function to its own directory plus reachable _shared files", () => {
    const paths = resolveEdgeFunctionSourcePaths(ROOT);
    expect(Object.keys(paths).sort()).toEqual(
      EDGE_FUNCTION_REGISTRY.map((entry) => entry.slug).sort(),
    );

    for (const entry of EDGE_FUNCTION_REGISTRY) {
      const files = paths[entry.slug];
      expect(files).toEqual([...files].sort());
      expect(new Set(files).size).toBe(files.length);

      for (const file of files) {
        expect(file.startsWith("supabase/functions/")).toBe(true);
        expect(file.includes("\\")).toBe(false);
        expect(existsSync(path.join(ROOT, file))).toBe(true);
      }
      for (const own of ownTsFiles(entry.slug)) {
        expect(files).toContain(own);
      }
      for (const other of EDGE_FUNCTION_REGISTRY) {
        if (other.slug === entry.slug) continue;
        expect(files.some((file) => file.startsWith(`supabase/functions/${other.slug}/`))).toBe(false);
      }

      const expectations = REAL_SHARED_EXPECTATIONS[entry.slug];
      for (const file of expectations.included) {
        expect(files).toContain(file);
      }
      for (const file of expectations.excluded) {
        expect(files).not.toContain(file);
      }
    }
  });

  it("follows transitive imports, terminates on cycles, ignores bare specifiers, excludes unreferenced shared files, and rejects broken imports", () => {
    withTempDir("edge-closure-", (dir) => {
      const fnRoot = path.join(dir, "supabase", "functions");
      for (const entry of EDGE_FUNCTION_REGISTRY) {
        mkdirSync(path.join(fnRoot, entry.slug), { recursive: true });
        writeFileSync(path.join(fnRoot, entry.slug, "index.ts"), "export {};\n", "utf8");
      }

      writeFileSync(
        path.join(fnRoot, "admin-api", "index.ts"),
        [
          'import { a } from "./a.ts";',
          'import { used } from "../_shared/used.ts";',
          'import { external } from "zod";',
          'import "https://deno.land/std@0.224.0/path/mod.ts";',
          "export { a, used, external };",
        ].join("\n") + "\n",
        "utf8",
      );
      writeFileSync(
        path.join(fnRoot, "admin-api", "a.ts"),
        'import { b } from "./b.ts";\nexport const a = b;\n',
        "utf8",
      );
      writeFileSync(
        path.join(fnRoot, "admin-api", "b.ts"),
        [
          'import { a } from "./a.ts";',
          'import { sharedA } from "../_shared/contracts/shared-a.ts";',
          "export const b = [a, sharedA];",
        ].join("\n") + "\n",
        "utf8",
      );

      mkdirSync(path.join(fnRoot, "_shared", "contracts"), { recursive: true });
      writeFileSync(
        path.join(fnRoot, "_shared", "used.ts"),
        'import { sharedA } from "./contracts/shared-a.ts";\nexport const used = sharedA;\n',
        "utf8",
      );
      writeFileSync(
        path.join(fnRoot, "_shared", "contracts", "shared-a.ts"),
        'import { sharedB } from "./shared-b.ts";\nexport const sharedA = sharedB;\n',
        "utf8",
      );
      writeFileSync(
        path.join(fnRoot, "_shared", "contracts", "shared-b.ts"),
        "export const sharedB = 1;\n",
        "utf8",
      );
      writeFileSync(
        path.join(fnRoot, "_shared", "unused.ts"),
        "export const unused = 1;\n",
        "utf8",
      );

      const paths = resolveEdgeFunctionSourcePaths(dir);
      expect(paths["admin-api"]).toEqual(
        [
          "supabase/functions/_shared/contracts/shared-a.ts",
          "supabase/functions/_shared/contracts/shared-b.ts",
          "supabase/functions/_shared/used.ts",
          "supabase/functions/admin-api/a.ts",
          "supabase/functions/admin-api/b.ts",
          "supabase/functions/admin-api/index.ts",
        ].sort(),
      );
      expect(paths["inferyard-feedback"]).toEqual(["supabase/functions/inferyard-feedback/index.ts"]);
      expect(paths["inferyard-submit"]).toEqual(["supabase/functions/inferyard-submit/index.ts"]);
      expect(paths["public-benchmarks"]).toEqual(["supabase/functions/public-benchmarks/index.ts"]);

      writeFileSync(
        path.join(fnRoot, "admin-api", "broken.ts"),
        'import { gone } from "./missing.ts";\nexport const broken = gone;\n',
        "utf8",
      );
      expect(() => resolveEdgeFunctionSourcePaths(dir)).toThrow(/Broken relative import "\.\/missing\.ts"/);
    });
  });

  it("advances only functions whose reachable sources changed in git history", () => {
    withTempDir("edge-closure-git-", (dir) => {
      const repo = path.join(dir, "repo");
      mkdirSync(path.join(repo, "supabase"), { recursive: true });
      cpSync(FUNCTIONS_DIR, path.join(repo, "supabase", "functions"), { recursive: true });
      runGit(repo, ["init", "-q", "-b", "main"]);

      const baselineTime = "2026-12-01T00:00:00Z";
      const submitOnlyTime = "2026-12-02T00:00:00Z";
      const submissionRulesTime = "2026-12-03T00:00:00Z";
      const sharedLoggerTime = "2026-12-04T00:00:00Z";

      commitAll(repo, "baseline edge functions", baselineTime);

      const baseline = getLatestCommitMsBySlug(repo);
      expect(baseline).toBeDefined();
      for (const entry of EDGE_FUNCTION_REGISTRY) {
        expect(baseline?.[entry.slug]).toBe(Date.parse(baselineTime));
      }

      const contractsDir = path.join(repo, "supabase", "functions", "_shared", "contracts");
      writeFileSync(
        path.join(contractsDir, "only-submit.ts"),
        'export const ONLY_SUBMIT_FLAG = "only-submit";\n',
        "utf8",
      );
      const submitIndexPath = path.join(repo, "supabase", "functions", "inferyard-submit", "index.ts");
      writeFileSync(
        submitIndexPath,
        'import { ONLY_SUBMIT_FLAG } from "../_shared/contracts/only-submit.ts";\n' +
          readFileSync(submitIndexPath, "utf8") +
          "\nvoid ONLY_SUBMIT_FLAG;\n",
        "utf8",
      );
      commitAll(repo, "add submit-only shared contract", submitOnlyTime);

      const afterSubmitOnly = getLatestCommitMsBySlug(repo);
      expect(afterSubmitOnly).toEqual({
        "admin-api": Date.parse(baselineTime),
        "inferyard-feedback": Date.parse(baselineTime),
        "inferyard-submit": Date.parse(submitOnlyTime),
        "public-benchmarks": Date.parse(baselineTime),
      });

      const submissionRulesPath = path.join(contractsDir, "submission-rules.ts");
      writeFileSync(
        submissionRulesPath,
        readFileSync(submissionRulesPath, "utf8") + "\nexport const SUBMISSION_RULES_REVISION = 2;\n",
        "utf8",
      );
      commitAll(repo, "touch submission rules", submissionRulesTime);

      const afterSubmissionRules = getLatestCommitMsBySlug(repo);
      expect(afterSubmissionRules).toEqual({
        "admin-api": Date.parse(baselineTime),
        "inferyard-feedback": Date.parse(baselineTime),
        "inferyard-submit": Date.parse(submissionRulesTime),
        "public-benchmarks": Date.parse(submissionRulesTime),
      });

      const loggerPath = path.join(repo, "supabase", "functions", "_shared", "logger.ts");
      writeFileSync(
        loggerPath,
        readFileSync(loggerPath, "utf8") + "\nexport const LOGGER_REVISION = 2;\n",
        "utf8",
      );
      commitAll(repo, "touch shared logger", sharedLoggerTime);

      const afterLogger = getLatestCommitMsBySlug(repo);
      expect(afterLogger).toEqual({
        "admin-api": Date.parse(sharedLoggerTime),
        "inferyard-feedback": Date.parse(sharedLoggerTime),
        "inferyard-submit": Date.parse(sharedLoggerTime),
        "public-benchmarks": Date.parse(sharedLoggerTime),
      });
    });
  });
});
