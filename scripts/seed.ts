import "./load-env";

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { closeDatabase, getDatabase } from "../src/db";
import {
  SEED_USAGE,
  loadSeedBundle,
  parseSeedArgs,
  runSeed,
  type SeedExecutionReport,
} from "../src/modules/content/seed-runner";
import { renderSeedApplySql, renderSeedPreviewSql } from "../src/modules/content/seed-sql";

const SEED_DIR = resolve("content/seed");

function formatSlugList(slugs: string[]): string {
  return slugs.length > 0 ? ` [${slugs.join(", ")}]` : "";
}

function printReport(report: SeedExecutionReport) {
  const prefix = report.dryRun ? "[dry-run 预演，未写入数据库] " : "";
  console.log(`${prefix}来源：新增 ${report.sources.added} 个，已有 ${report.sources.existing} 个。`);
  console.log(
    `${prefix}目录条目：新增 ${report.tools.added.length} 个${formatSlugList(report.tools.added)}，` +
      `更新 ${report.tools.updated.length} 个，` +
      `未改动 ${report.tools.unchanged.length} 个，` +
      `清理 ${report.tools.pruned.length} 个${formatSlugList(report.tools.pruned)}。`,
  );
  console.log(
    `${prefix}专题：新增 ${report.topics.added} 篇，更新 ${report.topics.updated} 篇，已存在未改动 ${report.topics.unchanged} 篇。`,
  );
  if (report.verified) {
    console.log(
      `落库核验通过：tools=${report.verified.toolCount}，topics=${report.verified.topicCount}，sources=${report.verified.sourceCount}。`,
    );
  }
}

async function main() {
  const options = parseSeedArgs(process.argv.slice(2));
  if (options.help) {
    console.log(SEED_USAGE);
    return;
  }

  const bundle = loadSeedBundle(SEED_DIR);
  for (const warning of bundle.warnings) {
    console.warn(`  ! ${warning}`);
  }

  if (options.emitSql) {
    const sqlText = options.dryRun
      ? renderSeedPreviewSql(bundle, options)
      : renderSeedApplySql(bundle, options);
    if (options.sqlOut) {
      const target = resolve(options.sqlOut);
      writeFileSync(target, sqlText, "utf8");
      const mode = options.dryRun ? "只读预演" : "单事务同步";
      console.log(`已生成${mode} SQL：${target}`);
      return;
    }
    process.stdout.write(sqlText);
    return;
  }

  const db = getDatabase();
  const report = await runSeed(db, bundle, options);
  printReport(report);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
