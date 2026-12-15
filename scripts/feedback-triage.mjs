// @ts-check
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  FEEDBACK_TRIAGE_USAGE,
  extractProjectRefFromUrl,
  parseFeedbackTriageArgs,
  validateProjectRef,
} from "./lib/feedback-triage-args.mjs";
import {
  buildMarkInvestigatingSql,
  buildPullFeedbackSql,
  buildReplyFeedbackSql,
  buildResolveFeedbackSql,
  normalizeMarkedTicket,
  normalizePulledTicket,
  normalizeRepliedTicket,
  parseProjectRefFromProjectsList,
  parseSupabaseQueryRows,
} from "./lib/feedback-triage-sql.mjs";
import { writePullSnapshot } from "./lib/feedback-triage-render.mjs";

if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile(".env.local");
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT") throw error;
  }
}

function resolveSupabaseRunner() {
  const probe = spawnSync("supabase", ["--version"], { stdio: "ignore" });
  if (probe.status === 0) {
    return { bin: "supabase", prefixArgs: /** @type {string[]} */ ([]) };
  }
  return { bin: "npx", prefixArgs: ["--yes", "supabase"] };
}

/**
 * @param {{ bin: string; prefixArgs: string[] }} runner
 * @param {string[]} args
 */
function execSupabase(runner, args) {
  try {
    return execFileSync(runner.bin, [...runner.prefixArgs, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err && typeof err.stderr === "string"
        ? err.stderr.trim()
        : "";
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(stderr ? `Supabase CLI 执行失败：${stderr}` : `Supabase CLI 执行失败：${message}`);
  }
}

/**
 * @param {{ bin: string; prefixArgs: string[] }} runner
 * @param {string | undefined} explicitRef
 * @param {string} projectName
 */
function resolveProjectRef(runner, explicitRef, projectName) {
  if (explicitRef) return explicitRef;
  if (process.env.SUPABASE_PROJECT_REF?.trim()) {
    return validateProjectRef(process.env.SUPABASE_PROJECT_REF);
  }
  const fromUrl = extractProjectRefFromUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (fromUrl) return fromUrl;

  const linkedFile = resolve("supabase/.temp/project-ref");
  if (existsSync(linkedFile)) {
    const content = readFileSync(linkedFile, "utf8").trim();
    if (content) return validateProjectRef(content);
  }

  const listStdout = execSupabase(runner, ["projects", "list", "-o", "json"]);
  return parseProjectRefFromProjectsList(listStdout, projectName);
}

/**
 * @param {{ bin: string; prefixArgs: string[] }} runner
 * @param {string} projectRef
 * @param {string} sql
 */
function runLinkedSql(runner, projectRef, sql) {
  const workdir = mkdtempSync(join(tmpdir(), "evolocal-feedback-"));
  try {
    const tempMetaDir = join(workdir, "supabase", ".temp");
    mkdirSync(tempMetaDir, { recursive: true });
    writeFileSync(join(tempMetaDir, "project-ref"), projectRef, "utf8");
    const sqlPath = join(workdir, "query.sql");
    writeFileSync(sqlPath, sql, "utf8");

    const stdout = execSupabase(runner, [
      "db",
      "query",
      "--linked",
      "--workdir",
      workdir,
      "-o",
      "json",
      "-f",
      sqlPath,
    ]);
    return parseSupabaseQueryRows(stdout);
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

function main() {
  const options = parseFeedbackTriageArgs(process.argv.slice(2));
  if (options.help) {
    console.log(FEEDBACK_TRIAGE_USAGE);
    return;
  }

  if (options.command === "mark-investigating" && options.dryRun) {
    const sql = buildMarkInvestigatingSql(options);
    if (options.json) {
      console.log(JSON.stringify({ dryRun: true, ids: options.ids, sql }, null, 2));
    } else {
      console.log("[dry-run 预演，未写入线上数据库]");
      console.log(sql);
    }
    return;
  }

  if ((options.command === "resolve" || options.command === "reply") && options.dryRun) {
    const sql =
      options.command === "resolve"
        ? buildResolveFeedbackSql(options)
        : buildReplyFeedbackSql(options);
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            dryRun: true,
            command: options.command,
            ids: options.ids,
            reply: options.reply,
            repliedBy: options.repliedBy ?? null,
            issueUrl: options.issueUrl?.url ?? null,
            sql,
          },
          null,
          2,
        ),
      );
    } else {
      console.log("[dry-run 预演，未写入线上数据库]");
      console.log(sql);
    }
    return;
  }

  const runner = resolveSupabaseRunner();
  const projectRef = resolveProjectRef(runner, options.projectRef, options.projectName);

  if (options.command === "pull") {
    const sql = buildPullFeedbackSql(options);
    const rows = runLinkedSql(runner, projectRef, sql);
    const tickets = rows.map(normalizePulledTicket);
    const outDir = resolve(options.outDir);
    const summary = writePullSnapshot(outDir, tickets, {
      fetchedAt: new Date().toISOString(),
      projectRef,
      filters: {
        statuses: options.statuses,
        sources: options.sources,
        categories: options.categories,
        limit: options.limit,
      },
    });

    if (options.json) {
      console.log(JSON.stringify(summary, null, 2));
      return;
    }

    console.log(`已拉取 InferYard 反馈 ${summary.count} 条（项目 ${projectRef}）→ ${outDir}`);
    if (summary.count === 0) {
      console.log("当前筛选条件下暂无待处理反馈。");
      return;
    }
    for (const item of summary.tickets) {
      const code = item.error_code ? ` [${item.error_code}]` : "";
      console.log(`  #${item.id} (${item.source}/${item.category})${code} ${item.title} -> ${item.file}`);
    }
    return;
  }

  if (options.command === "mark-investigating") {
    const sql = buildMarkInvestigatingSql(options);
    const rows = runLinkedSql(runner, projectRef, sql);
    const updated = rows.map(normalizeMarkedTicket);
    const updatedIds = new Set(updated.map((row) => row.id));
    const skippedIds = options.ids.filter((id) => !updatedIds.has(id));

    if (options.json) {
      console.log(JSON.stringify({ projectRef, updated, skippedIds }, null, 2));
      return;
    }

    console.log(
      `已完成状态流转 open -> investigating（项目 ${projectRef}）：成功 ${updated.length} 条，跳过 ${skippedIds.length} 条。`,
    );
    for (const row of updated) {
      const issueSuffix = row.github_issue_url ? ` (${row.github_issue_url})` : "";
      console.log(`  ✓ #${row.id} [${row.source}] -> ${row.status}${issueSuffix}`);
    }
    if (skippedIds.length > 0) {
      console.log(`  - 已跳过（非 open、非 InferYard 来源或不存在）：${skippedIds.map((id) => `#${id}`).join(", ")}`);
    }
    return;
  }

  const sql =
    options.command === "resolve"
      ? buildResolveFeedbackSql(options)
      : buildReplyFeedbackSql(options);
  const rows = runLinkedSql(runner, projectRef, sql);
  const updated = rows.map(normalizeRepliedTicket);
  const updatedIds = new Set(updated.map((row) => row.id));
  const skippedIds = options.ids.filter((id) => !updatedIds.has(id));

  if (options.json) {
    console.log(JSON.stringify({ command: options.command, projectRef, updated, skippedIds }, null, 2));
    return;
  }

  const actionLabel =
    options.command === "resolve"
      ? "已完成工单回复并标记为 resolved"
      : "已完成工单回复（保留当前状态）";
  console.log(
    `${actionLabel}（项目 ${projectRef}）：成功 ${updated.length} 条，跳过 ${skippedIds.length} 条。`,
  );
  for (const row of updated) {
    const bySuffix = row.admin_replied_by ? ` by @${row.admin_replied_by}` : "";
    const issueSuffix = row.github_issue_url ? ` (${row.github_issue_url})` : "";
    console.log(`  ✓ #${row.id} [${row.source}] status=${row.status}${bySuffix}${issueSuffix}`);
  }
  if (skippedIds.length > 0) {
    console.log(
      `  - 已跳过（非 open/investigating、非 InferYard 来源或不存在）：${skippedIds.map((id) => `#${id}`).join(", ")}`,
    );
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
