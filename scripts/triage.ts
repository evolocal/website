import "./load-env";

import { closeDatabase, getDatabase } from "../src/db";
import { withIngestLock } from "../src/modules/ingest/lock";
import { readLlmTriageConfig, runTriage } from "../src/modules/ingest/triage";

async function main() {
  const config = readLlmTriageConfig();
  if (!config) {
    console.log("未配置 LLM_API_KEY，跳过 AI 预审与中文草稿补全。");
    return;
  }

  const startedAt = Date.now();
  const locked = await withIngestLock((signal) =>
    runTriage(getDatabase(), {
      config,
      githubToken: process.env.GITHUB_TOKEN ?? null,
      signal,
    }),
  );
  if (!locked.acquired) {
    console.log("已有抓取或预审任务正在运行，本轮跳过。");
    return;
  }

  const summary = locked.value;
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    [
      `AI 预审完成（模型 ${config.model}，模式 ${config.mode}），用时 ${seconds}s`,
      `待审处理 ${summary.processed} 条：自动通过 ${summary.autoApproved}，自动拒绝 ${summary.autoRejected}，保留待审 ${summary.keptPending}`,
      `（模型原始建议：推荐 ${summary.approvedSuggested} / 待定 ${summary.maybeSuggested} / 拒绝 ${summary.rejectedSuggested}）`,
      `已发布补中文 ${summary.enrichedApproved} 条，出错 ${summary.errors.length} 条`,
    ].join("\n"),
  );
  for (const error of summary.errors) {
    console.error(`  ! #${error.id} ${error.title}: ${error.message}`);
  }
  if (summary.errors.length > 0 && summary.processed === 0 && summary.enrichedApproved === 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
