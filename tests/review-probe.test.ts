import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const PROBE_SCRIPT = path.resolve(process.cwd(), "scripts/review-probe.mjs");

const MATCHING_LOCKFILE = `${JSON.stringify({ name: "fixture-app", lockfileVersion: 3, packages: {} }, null, 2)}\n`;
const STALE_LOCKFILE = `${JSON.stringify({ name: "fixture-app", lockfileVersion: 3, packages: { stale: {} } }, null, 2)}\n`;

function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

function runGit(cwd: string, args: string[]): void {
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

function initGitRepo(repoDir: string, lockfileContent: string): void {
  fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
  fs.writeFileSync(path.join(repoDir, "package.json"), JSON.stringify({ name: "fixture-app", private: true }), "utf8");
  fs.writeFileSync(path.join(repoDir, "package-lock.json"), lockfileContent, "utf8");
  fs.writeFileSync(path.join(repoDir, "src/index.txt"), "committed-v1\n", "utf8");

  runGit(repoDir, ["init", "-q"]);
  runGit(repoDir, ["config", "user.name", "Probe Test"]);
  runGit(repoDir, ["config", "user.email", "probe@example.com"]);
  runGit(repoDir, ["add", "."]);
  runGit(repoDir, ["commit", "-q", "-m", "init"]);
}

function createFakeDepsRepo(dir: string, lockfileContent: string, markerPkg: string): void {
  const nmDir = path.join(dir, "node_modules");
  fs.mkdirSync(path.join(nmDir, markerPkg), { recursive: true });
  fs.writeFileSync(path.join(dir, "package-lock.json"), lockfileContent, "utf8");
  fs.writeFileSync(path.join(nmDir, markerPkg, "index.js"), `export const marker = "${markerPkg}";\n`, "utf8");
}

function runProbe(args: string[]) {
  return spawnSync(process.execPath, [PROBE_SCRIPT, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

describe("scripts/review-probe.mjs", () => {
  it("auto-discovers hash-matched sibling node_modules via symlink, isolates sandbox writes, and keeps target repo clean", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "review-probe-isolation-"));
    try {
      const targetRepo = path.join(tempRoot, "target-repo");
      const staleSibling = path.join(tempRoot, "aaa-stale-sibling");
      const matchingSibling = path.join(tempRoot, "zzz-matching-sibling");
      const sandboxDir = path.join(tempRoot, "out-sandbox");
      const probeScript = path.join(tempRoot, "verify-sandbox.mjs");

      initGitRepo(targetRepo, MATCHING_LOCKFILE);
      createFakeDepsRepo(staleSibling, STALE_LOCKFILE, "stale-pkg");
      createFakeDepsRepo(matchingSibling, MATCHING_LOCKFILE, "matched-pkg");
      const matchingNm = path.join(matchingSibling, "node_modules");

      fs.writeFileSync(
        probeScript,
        [
          'import fs from "node:fs";',
          'import path from "node:path";',
          "const nm = path.join(process.cwd(), 'node_modules');",
          "if (!fs.lstatSync(nm).isSymbolicLink()) process.exit(11);",
          "if (!fs.existsSync(path.join(nm, 'matched-pkg', 'index.js'))) process.exit(12);",
          "if (fs.existsSync(path.join(nm, 'stale-pkg', 'index.js'))) process.exit(13);",
          "fs.mkdirSync(path.join(process.cwd(), '.next', 'types'), { recursive: true });",
          "fs.writeFileSync(path.join(process.cwd(), '.next', 'types', 'probe.d.ts'), 'export {};\\n');",
          'console.log("RESOLVED_NM=" + fs.realpathSync(nm));',
          'console.log("SANDBOX_CWD=" + fs.realpathSync(process.cwd()));',
        ].join("\n"),
        "utf8",
      );

      const expectedSandboxCwd = path.join(fs.realpathSync(tempRoot), "out-sandbox");
      const res = runProbe(["--repo", targetRepo, "--out", sandboxDir, "--run", probeScript]);
      expect(res.status, res.stderr).toBe(0);
      expect(res.stdout).toContain(`RESOLVED_NM=${fs.realpathSync(matchingNm)}`);
      expect(res.stdout).toContain(`SANDBOX_CWD=${expectedSandboxCwd}`);

      expect(git(targetRepo, ["status", "--porcelain=v1", "--untracked-files=all"])).toBe("");
      expect(fs.existsSync(path.join(targetRepo, "node_modules"))).toBe(false);
      expect(fs.existsSync(path.join(targetRepo, ".next"))).toBe(false);
      expect(fs.existsSync(sandboxDir)).toBe(false);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("refuses mismatched package-lock.json hash and guides caller to --deps-from or --install", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "review-probe-mismatch-"));
    try {
      const targetRepo = path.join(tempRoot, "target-repo");
      const staleDeps = path.join(tempRoot, "stale-deps");
      const sandboxDir = path.join(tempRoot, "out-sandbox");

      initGitRepo(targetRepo, MATCHING_LOCKFILE);
      createFakeDepsRepo(staleDeps, STALE_LOCKFILE, "stale-pkg");

      const res = runProbe(["--repo", targetRepo, "--out", sandboxDir, "--deps-from", staleDeps]);
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("No reusable node_modules found");
      expect(res.stderr).toContain("--install");
      expect(fs.existsSync(path.join(sandboxDir, "node_modules"))).toBe(false);
      expect(git(targetRepo, ["status", "--porcelain=v1", "--untracked-files=all"])).toBe("");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("preserves sandbox directory with --keep when probe fails and overlays uncommitted changes", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "review-probe-keep-"));
    try {
      const targetRepo = path.join(tempRoot, "target-repo");
      const depsRepo = path.join(tempRoot, "deps-repo");
      const sandboxDir = path.join(tempRoot, "kept-sandbox");
      const failingProbe = path.join(tempRoot, "failing-probe.mjs");

      initGitRepo(targetRepo, MATCHING_LOCKFILE);
      createFakeDepsRepo(depsRepo, MATCHING_LOCKFILE, "matched-pkg");
      const depsNm = path.join(depsRepo, "node_modules");
      fs.writeFileSync(path.join(targetRepo, "src/wip.txt"), "uncommitted-draft\n", "utf8");
      const beforeStatus = git(targetRepo, ["status", "--porcelain=v1", "--untracked-files=all"]);

      fs.writeFileSync(
        failingProbe,
        [
          'import fs from "node:fs";',
          'const wip = fs.readFileSync("src/wip.txt", "utf8").trim();',
          'console.log("WIP=" + wip);',
          "process.exit(42);",
        ].join("\n"),
        "utf8",
      );

      const res = runProbe([
        "--repo",
        targetRepo,
        "--out",
        sandboxDir,
        "--deps-from",
        depsRepo,
        "--keep",
        "--run",
        failingProbe,
      ]);
      expect(res.status).toBe(42);
      expect(res.stdout).toContain("WIP=uncommitted-draft");
      expect(res.stdout).toContain(`sandbox kept at: ${sandboxDir}`);
      expect(fs.existsSync(sandboxDir)).toBe(true);
      expect(fs.lstatSync(path.join(sandboxDir, "node_modules")).isSymbolicLink()).toBe(true);
      expect(fs.realpathSync(path.join(sandboxDir, "node_modules"))).toBe(fs.realpathSync(depsNm));
      expect(git(targetRepo, ["status", "--porcelain=v1", "--untracked-files=all"])).toBe(beforeStatus);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("fails with exit code 3 when the target repository is polluted during execution", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "review-probe-guardrail-"));
    try {
      const targetRepo = path.join(tempRoot, "target-repo");
      const depsRepo = path.join(tempRoot, "deps-repo");
      const sandboxDir = path.join(tempRoot, "out-sandbox");
      const pollutingProbe = path.join(tempRoot, "pollute.mjs");

      initGitRepo(targetRepo, MATCHING_LOCKFILE);
      createFakeDepsRepo(depsRepo, MATCHING_LOCKFILE, "matched-pkg");

      fs.writeFileSync(
        pollutingProbe,
        [
          'import fs from "node:fs";',
          'import path from "node:path";',
          'fs.writeFileSync(path.join(process.env.REVIEW_PROBE_REPO, "stray-artifact.txt"), "oops\\n");',
        ].join("\n"),
        "utf8",
      );

      const res = runProbe([
        "--repo",
        targetRepo,
        "--out",
        sandboxDir,
        "--deps-from",
        depsRepo,
        "--run",
        pollutingProbe,
      ]);
      expect(res.status).toBe(3);
      expect(res.stderr).toContain("GUARDRAIL VIOLATION");
      expect(res.stderr).toContain("stray-artifact.txt");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("refuses sandbox paths inside the target repository", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "review-probe-inside-"));
    try {
      const targetRepo = path.join(tempRoot, "target-repo");
      initGitRepo(targetRepo, MATCHING_LOCKFILE);

      const nestedInside = path.join(targetRepo, "nested", "sandbox");
      const res = runProbe(["--repo", targetRepo, "--out", nestedInside]);
      expect(res.status).toBe(2);
      expect(res.stderr).toContain("must be outside target repository");
      expect(fs.existsSync(path.join(targetRepo, "nested"))).toBe(false);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("rejects both committed and dirty repository symlinks before running probes", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "review-probe-symlink-"));
    try {
      const targetRepo = path.join(tempRoot, "target-repo");
      const depsRepo = path.join(tempRoot, "deps-repo");
      const sandboxDir = path.join(tempRoot, "out-sandbox");
      const externalMarker = path.join(tempRoot, "external-marker.txt");
      const escapeProbe = path.join(tempRoot, "escape-probe.mjs");

      initGitRepo(targetRepo, MATCHING_LOCKFILE);
      createFakeDepsRepo(depsRepo, MATCHING_LOCKFILE, "matched-pkg");
      fs.writeFileSync(externalMarker, "clean\n", "utf8");
      fs.writeFileSync(
        escapeProbe,
        'import fs from "node:fs"; fs.writeFileSync("escape-link", "sandbox-write\\n");',
        "utf8",
      );

      fs.symlinkSync(externalMarker, path.join(targetRepo, "escape-link"));
      const dirtyRes = runProbe([
        "--repo",
        targetRepo,
        "--out",
        sandboxDir,
        "--deps-from",
        depsRepo,
        "--run",
        escapeProbe,
      ]);
      expect(dirtyRes.status).toBe(1);
      expect(dirtyRes.stderr).toContain("Repository symlink is not allowed");
      expect(fs.readFileSync(externalMarker, "utf8")).toBe("clean\n");

      runGit(targetRepo, ["add", "escape-link"]);
      runGit(targetRepo, ["commit", "-m", "add symlink"]);
      const committedRes = runProbe([
        "--repo",
        targetRepo,
        "--out",
        sandboxDir,
        "--deps-from",
        depsRepo,
        "--run",
        escapeProbe,
      ]);
      expect(committedRes.status).toBe(1);
      expect(committedRes.stderr).toContain("Repository symlink is not allowed");
      expect(fs.readFileSync(externalMarker, "utf8")).toBe("clean\n");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
