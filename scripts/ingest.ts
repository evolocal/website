import "./load-env";

import { closeDatabase, getDatabase } from "../src/db";
import { withIngestLock } from "../src/modules/ingest/lock";
import { runIngest } from "../src/modules/ingest/run";

function resolveTrigger(): "cron" | "manual" {
  if (process.argv.includes("--cron") || process.env.INGEST_TRIGGER === "cron") return "cron";
  return "manual";
}

async function main() {
  const trigger = resolveTrigger();
  const locked = await withIngestLock((signal) =>
    runIngest(getDatabase(), {
      trigger,
      githubToken: process.env.GITHUB_TOKEN ?? null,
      signal,
    }),
  );
  if (!locked.acquired) {
    console.log("已有另一轮抓取正在运行，本轮跳过。");
    return;
  }

  const summary = locked.value;
  const seconds = ((summary.finishedAt.getTime() - summary.startedAt.getTime()) / 1000).toFixed(1);

  console.log(
    [
      `抓取完成（${trigger}），用时 ${seconds}s`,
      `来源 ${summary.sourcesOk}/${summary.sourceCount} 正常，取回 ${summary.fetched} 条`,
      `新写入 ${summary.inserted} 条：待审 ${summary.pending}，自动通过 ${summary.autoApproved}，判为不相关 ${summary.rejected}`,
      `重复 ${summary.duplicates} 条，刷新星标 ${summary.starsRefreshed} 个`,
    ].join("\n"),
  );
  for (const error of summary.errors) {
    console.error(`  ! ${error.source}: ${error.message}`);
  }

  if (summary.sourceCount === 0) {
    console.error("没有已启用的抓取来源，已标记本轮任务为失败。");
    process.exitCode = 1;
  } else if (summary.sourcesOk === 0) {
    console.error("所有已启用来源均抓取失败，已标记本轮任务为失败。");
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
