import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createLogger, serializeError } from "@/lib/logger";

import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

const POSTGRES_UNIQUE_VIOLATION = "23505";
const poolLogger = createLogger("db:pool");

function hasUniqueViolationCode(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    value.code === POSTGRES_UNIQUE_VIOLATION
  );
}

export function isUniqueViolation(error: unknown): boolean {
  if (hasUniqueViolationCode(error)) return true;
  if (typeof error === "object" && error !== null && "cause" in error) {
    return hasUniqueViolationCode(error.cause);
  }
  return false;
}

declare global {
  var __localAiHubPool: Pool | undefined;
  var __localAiHubDb: Database | undefined;
}

function createDatabase(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "缺少 DATABASE_URL。本地开发先运行 `npm run db:start`，配置说明见 .env.example。",
    );
  }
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
