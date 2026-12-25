import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createLogger, serializeError } from "@/lib/logger";

import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

const POSTGRES_UNIQUE_VIOLATION = "23505";
const poolLogger = createLogger("db:pool");

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const direct = (error as { code?: unknown }).code;
  if (direct === POSTGRES_UNIQUE_VIOLATION) return true;
  const cause = (error as { cause?: unknown }).cause;
  return typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === POSTGRES_UNIQUE_VIOLATION;
}

declare global {
  var __localAiHubPool: Pool | undefined;
  var __localAiHubDb: Database | undefined;
}

// 挂在 globalThis 上，避免开发态 HMR 重复创建连接池导致 Postgres 连接耗尽。
function createDatabase(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "缺少 DATABASE_URL。本地开发先运行 `npm run db:start`，配置说明见 .env.example。",
    );
  }
  // STATIC_EXPORT=1 下每个 Next 构建 worker 限制为 1 连接，避免冲破 Supabase 免费版 Session Pooler 15 连接上限。
  const isStaticExport = process.env.STATIC_EXPORT === "1";
  const defaultPoolMax = isStaticExport ? 1 : 5;
  const parsedPoolMax = Number.parseInt(process.env.DB_POOL_MAX ?? "", 10);
  const max = Number.isFinite(parsedPoolMax) && parsedPoolMax > 0 ? parsedPoolMax : defaultPoolMax;
  const pool = new Pool({
    connectionString: url,
    max,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: isStaticExport ? 5_000 : 30_000,
    statement_timeout: isStaticExport ? 30_000 : 15_000,
    lock_timeout: 10_000,
    idle_in_transaction_session_timeout: 30_000,
  });
  pool.on("error", (error) => {
    // pg 空闲连接被服务端断开时会触发 error，无监听会导致进程崩溃。
    poolLogger.error("db_pool_error", { error: serializeError(error) });
  });
  globalThis.__localAiHubPool = pool;
  return drizzle({ client: pool, schema });
}

export function getDatabase(): Database {
  globalThis.__localAiHubDb ??= createDatabase();
  return globalThis.__localAiHubDb;
}

export async function closeDatabase(): Promise<void> {
  await globalThis.__localAiHubPool?.end();
  globalThis.__localAiHubPool = undefined;
  globalThis.__localAiHubDb = undefined;
}
