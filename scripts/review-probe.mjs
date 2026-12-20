#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

const USAGE = `Usage: node scripts/review-probe.mjs [options]
  --repo <dir>         Target git repository (default: cwd)
  --out <dir>          Out-of-repo sandbox dir (default: /tmp/website-review-probe-<short-sha>)
  --deps-from <dir>    Explicit repo dir with matching package-lock.json and node_modules
  --vitest <file...>   Run vitest on one or more test files inside sandbox
  --typecheck          Run next typegen && tsc --noEmit inside sandbox
  --run <script>       Execute external Node probe script inside sandbox
  --install            Allow offline npm ci inside sandbox when no matching node_modules exists
  --keep               Keep sandbox directory after execution (e.g. to re-run red->green)
  --help, -h           Show this help`;

const SKIP_PREFIXES = ["node_modules/", ".next/", "out/", ".static-stage/"];

function failUsage(msg) {
  console.error(`[review-probe] ${msg}\n\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    repo: process.cwd(),
    out: null,
    depsFrom: null,
    vitest: [],
    typecheck: false,
    run: null,
    install: false,
    keep: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) failUsage(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--repo") opts.repo = next();
    else if (arg === "--out") opts.out = next();
    else if (arg === "--deps-from") opts.depsFrom = next();
    else if (arg === "--typecheck") opts.typecheck = true;
    else if (arg === "--run") opts.run = resolve(next());
    else if (arg === "--install") opts.install = true;
    else if (arg === "--keep") opts.keep = true;
    else if (arg === "--vitest") {
      const start = i + 1;
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) opts.vitest.push(argv[++i]);
      if (i < start) failUsage("Missing test file(s) after --vitest");
    } else failUsage(`Unknown argument: ${arg}`);
  }
  return opts;
}

function git(repo, args, extra = {}) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", ...extra });
}

function snapshotRepo(repo) {
  return {
    head: git(repo, ["rev-parse", "HEAD"]).trim(),
    status: git(repo, ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"]),
  };
}

function sha256File(filePath) {
  return fs.existsSync(filePath) ? createHash("sha256").update(fs.readFileSync(filePath)).digest("hex") : null;
}

function resolveRealPath(targetPath) {
  const abs = resolve(targetPath);
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) return abs;
    cur = parent;
  }
  return join(fs.realpathSync(cur), relative(cur, abs));
}

function assertOutOfRepo(repoRoot, outDir) {
  const rel = relative(fs.realpathSync(repoRoot), resolveRealPath(outDir));
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    failUsage(`Sandbox directory must be outside target repository: ${resolve(outDir)}`);
  }
}

function assertNoRepoSymlinks(rootDir, currentDir = rootDir) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = join(currentDir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Repository symlink is not allowed inside review sandbox: ${relative(rootDir, fullPath)}`);
    }
    if (entry.isDirectory()) {
      assertNoRepoSymlinks(rootDir, fullPath);
    }
  }
}

function exportSandbox(repoRoot, outDir) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const archive = execFileSync("git", ["-C", repoRoot, "archive", "--format=tar", "HEAD"], {
    maxBuffer: 256 * 1024 * 1024,
  });
  execFileSync("tar", ["-x", "-C", outDir], { input: archive });

  const entries = git(repoRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).split("\0").filter(Boolean);
  for (let i = 0; i < entries.length; i += 1) {
    const code = entries[i].slice(0, 2);
    const relPath = entries[i].slice(3);
    if (code[0] === "R" || code[0] === "C") {
      const origPath = entries[++i];
      if (code[0] === "R" && origPath && !fs.existsSync(join(repoRoot, origPath))) {
        fs.rmSync(join(outDir, origPath), { recursive: true, force: true });
      }
    }
    if (SKIP_PREFIXES.some((p) => relPath === p.slice(0, -1) || relPath.startsWith(p))) continue;
    const src = join(repoRoot, relPath);
    const dest = join(outDir, relPath);
    let stat = null;
    try {
      stat = fs.lstatSync(src);
    } catch {
      stat = null;
    }
    if (!stat) {
      fs.rmSync(dest, { recursive: true, force: true });
    } else if (stat.isSymbolicLink()) {
      throw new Error(`Repository symlink is not allowed inside review sandbox: ${relPath}`);
    } else if (!stat.isDirectory()) {
      fs.mkdirSync(dirname(dest), { recursive: true });
      fs.cpSync(src, dest, { force: true });
    }
  }

  assertNoRepoSymlinks(outDir);
}

function isValidNodeModules(nmPath) {
  try {
    return fs.statSync(nmPath).isDirectory() && fs.readdirSync(nmPath).length > 0;
  } catch {
    return false;
  }
}

function collectCandidateDirs(repoRoot, explicitDir) {
  if (explicitDir) return [resolve(explicitDir)];
  const dirs = new Set([repoRoot]);
  try {
    for (const line of git(repoRoot, ["worktree", "list", "--porcelain"]).split("\n")) {
      if (line.startsWith("worktree ")) dirs.add(line.slice("worktree ".length).trim());
    }
  } catch {
    // Ignore when git worktree metadata is unavailable.
  }
  const base = basename(repoRoot);
  const parent = dirname(repoRoot);
  for (const dir of [parent, dirname(parent)]) {
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.add(dir === parent ? join(dir, entry.name) : join(dir, entry.name, base));
      }
    } catch {
      // Ignore unreadable sibling directories.
    }
  }
  return [...dirs];
}

function mountDependencies(repoRoot, outDir, opts) {
  const lockHash = sha256File(join(outDir, "package-lock.json"));
  for (const dir of collectCandidateDirs(repoRoot, opts.depsFrom)) {
    const nm = join(dir, "node_modules");
    if (!isValidNodeModules(nm)) continue;
    if (lockHash && sha256File(join(dir, "package-lock.json")) !== lockHash) continue;
    const realNm = fs.realpathSync(nm);
    fs.symlinkSync(realNm, join(outDir, "node_modules"), "dir");
    console.log(`[review-probe] symlinked node_modules -> ${realNm}${lockHash ? ` (lock ${lockHash.slice(0, 12)})` : ""}`);
    return;
  }
  if (opts.install) {
    console.log("[review-probe] no matching node_modules found; running offline npm ci in sandbox...");
    const res = spawnSync("npm", ["ci", "--prefer-offline"], { cwd: outDir, stdio: "inherit" });
    if (res.status !== 0) throw new Error(`Sandbox npm ci failed with exit code ${res.status ?? 1}`);
    return;
  }
  const suffix = lockHash ? ` matching package-lock.json (${lockHash.slice(0, 12)})` : "";
  throw new Error(
    `No reusable node_modules found${suffix}. Pass --deps-from <dir> or --install to install offline inside the out-of-repo sandbox.`,
  );
}

function runStep(cmd, args, cwd, env = process.env) {
  const res = spawnSync(cmd, args, { cwd, stdio: "inherit", env });
  if (res.error) throw res.error;
  return res.status ?? 1;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  const repoRoot = fs.realpathSync(git(resolve(opts.repo), ["rev-parse", "--show-toplevel"]).trim());
  const shortSha = git(repoRoot, ["rev-parse", "--short", "HEAD"]).trim();
  const baseTmp = process.platform === "win32" ? tmpdir() : "/tmp";
  const outDir = resolve(opts.out ?? join(baseTmp, `website-review-probe-${shortSha}`));
  assertOutOfRepo(repoRoot, outDir);

  const before = snapshotRepo(repoRoot);
  const hasActions = opts.vitest.length > 0 || opts.typecheck || Boolean(opts.run);
  let exitCode = 0;

  try {
    exportSandbox(repoRoot, outDir);
    mountDependencies(repoRoot, outDir, opts);
    console.log(`[review-probe] sandbox ready: ${outDir}`);
    if (opts.typecheck) {
      const nextBin = join(outDir, "node_modules", "next", "dist", "bin", "next");
      const tscBin = join(outDir, "node_modules", ".bin", "tsc");
      exitCode = runStep(process.execPath, [nextBin, "typegen"], outDir);
      if (exitCode === 0) exitCode = runStep(tscBin, ["--noEmit"], outDir);
    }
    if (exitCode === 0 && opts.vitest.length > 0) {
      exitCode = runStep(join(outDir, "node_modules", ".bin", "vitest"), ["run", ...opts.vitest], outDir);
    }
    if (exitCode === 0 && opts.run) {
      const env = { ...process.env, REVIEW_PROBE_SANDBOX: outDir, REVIEW_PROBE_REPO: repoRoot };
      exitCode = runStep(process.execPath, [opts.run], outDir, env);
    }
  } catch (error) {
    console.error(`[review-probe] ERROR: ${error instanceof Error ? error.message : String(error)}`);
    exitCode = 1;
  } finally {
    const after = snapshotRepo(repoRoot);
    if (after.status !== before.status || after.head !== before.head) {
      console.error("[review-probe] GUARDRAIL VIOLATION: target repository state changed during probe!");
      console.error(`  HEAD: ${before.head} -> ${after.head}`);
      console.error(`  status before:\n${before.status || "(clean)"}\n  status after:\n${after.status || "(clean)"}`);
      exitCode = 3;
    }
    if (!opts.keep && hasActions) fs.rmSync(outDir, { recursive: true, force: true });
    else if (fs.existsSync(outDir)) console.log(`[review-probe] sandbox kept at: ${outDir}`);
  }
  process.exitCode = exitCode;
}

main();
