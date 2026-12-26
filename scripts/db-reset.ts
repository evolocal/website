import "./load-env";

import { resolve } from "node:path";

import { Client } from "pg";

import { runMigrations } from "../src/db/migrate";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("缺少 DATABASE_URL。本地开发先运行 `npm run db:start`，配置说明见 .env.example。");
    process.exit(1);
  }
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    console.error(`拒绝执行：db:reset 只能用于本机数据库，当前地址指向 ${host}。`);
    process.exit(1);
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("DROP SCHEMA public CASCADE");
    await client.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await client.query("CREATE SCHEMA public");
  } finally {
    await client.end();
  }
  await runMigrations(url, resolve("drizzle"));
  console.log("本地数据库已重置，迁移已执行。");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
