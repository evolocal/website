import { Client } from "pg";

import { createLogger, serializeError } from "@/lib/logger";

// Next.js 会分开打包 Server Action 与 Route Handler，进程内标志挂在 globalThis 上共享；跨进程靠 Postgres 会话级 advisory lock 互斥。
const LOCK_KEY = Symbol.for("local-ai-hub.ingest-lock");
const INGEST_ADVISORY_LOCK_KEY = 7_312_577_412;
const LOCK_STATEMENT_TIMEOUT_MS = 30_000;
const logger = createLogger("ingest:lock");

interface IngestLockState {
  locked: boolean;
}

function state(): IngestLockState {
  const globals = globalThis as typeof globalThis & { [LOCK_KEY]?: IngestLockState };
  return (globals[LOCK_KEY] ??= { locked: false });
}

export type IngestLockResult<T> = { acquired: true; value: T } | { acquired: false };

export function assertSessionPoolerConnectionString(connectionString: string): void {
  let port = "";
  try {
    port = new URL(connectionString).port;
  } catch {
    const match = /:(\d+)(?:\/|\?|$)/.exec(connectionString);
    port = match?.[1] ?? "";
  }
  if (port === "6543") {
    throw new Error(
      "DATABASE_URL uses port 6543 (Supabase Transaction Pooler), which is incompatible with Postgres session-level advisory locks. Switch DATABASE_URL to the Session Pooler on port 5432.",
    );
  }
}

export async function withIngestLock<T>(
  work: () => Promise<T>,
  connectionString = process.env.DATABASE_URL,
): Promise<IngestLockResult<T>> {
  const current = state();
  if (current.locked) return { acquired: false };
  if (!connectionString) {
    throw new Error("缺少 DATABASE_URL。本地开发先运行 `npm run db:start`，配置说明见 .env.example。");
  }
  assertSessionPoolerConnectionString(connectionString);

  current.locked = true;
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 10_000,
    statement_timeout: LOCK_STATEMENT_TIMEOUT_MS,
    keepAlive: true,
  });
  client.on("error", (error) => {
    logger.error("ingest_lock_client_error", { error: serializeError(error) });
  });

  let dbLocked = false;
  try {
    await client.connect();
    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [
      INGEST_ADVISORY_LOCK_KEY,
    ]);
    if (!rows[0]?.locked) return { acquired: false };
    dbLocked = true;
    const value = await work();
    return { acquired: true, value };
  } finally {
    try {
      if (dbLocked) {
        await client.query("SELECT pg_advisory_unlock($1)", [INGEST_ADVISORY_LOCK_KEY]).catch((error) => {
          logger.error("ingest_lock_unlock_failed", {
            lock_key: INGEST_ADVISORY_LOCK_KEY,
            error: serializeError(error),
          });
        });
      }
    } finally {
      await client.end().catch((error) => {
        logger.warn("ingest_lock_client_end_failed", { error: serializeError(error) });
      });
      current.locked = false;
    }
  }
}
