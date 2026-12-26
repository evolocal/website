import { resolve } from "node:path";

import { closeDatabase, getDatabase } from "./db";
import { runMigrations } from "./db/migrate";
import { ensureInitialAdmin } from "./modules/admin-auth/admins";

async function setup() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.warn("[启动] 未设置 DATABASE_URL：跳过数据库迁移和管理员创建。");
    return;
  }

  if (process.env.AUTO_MIGRATE !== "false") {
    await runMigrations(url, resolve("drizzle"));
    console.log("[启动] 数据库迁移已是最新。");
  }

  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (email && password) {
    const result = await ensureInitialAdmin(getDatabase(), { email, password });
    if (result === "created") console.log(`[启动] 已创建管理员 ${email}。`);
  }

  await closeDatabase();
}

export default setup;
