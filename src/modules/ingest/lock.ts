import { Client } from "pg";

import { createLogger, serializeError } from "@/lib/logger";

const LOCK_KEY = Symbol.for("local-ai-hub.ingest-lock");
const INGEST_ADVISORY_LOCK_KEY = 7_312_577_412;
const LOCK_STATEMENT_TIMEOUT_MS = 30_000;
const logger = createLogger("ingest:lock");

interface IngestLockState {
  locked: boolean;
}

function isIngestLockState(value: unknown): value is IngestLockState {
  return (
    typeof value === "object" &&
    value !== null &&
    "locked" in value &&
    typeof value.locked === "boolean"
  );
}

function state(): IngestLockState {
  const existing: unknown = Reflect.get(globalThis, LOCK_KEY);
  if (isIngestLockState(existing)) return existing;
  const created: IngestLockState = { locked: false };
  Reflect.set(globalThis, LOCK_KEY, created);
  return created;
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
  work: (signal: AbortSignal) => Promise<T>,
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

  const controller = new AbortController();
  const monitor: { closing: boolean; lostError: Error | null } = {
    closing: false,
    lostError: null,
  };
  let rejectLockLost: ((error: Error) => void) | null = null;
  const lockLostPromise = new Promise<never>((_, reject) => {
    rejectLockLost = reject;
  });
  lockLostPromise.catch(() => {});

  const markLockLost = (error: Error) => {
    if (monitor.closing || monitor.lostError) return;
    monitor.lostError = error;
    controller.abort(error);
    rejectLockLost?.(error);
  };

  client.on("error", (error) => {
    logger.error("ingest_lock_client_error", { error: serializeError(error) });
    const detail = error instanceof Error ? error.message : String(error);
    markLockLost(
      new Error(`Ingest advisory lock lost due to Postgres client error: ${detail}`, {
        cause: error,
      }),
    );
  });

  client.on("end", () => {
    if (monitor.closing || monitor.lostError) return;
    logger.error("ingest_lock_client_ended", { lock_key: INGEST_ADVISORY_LOCK_KEY });
    markLockLost(new Error("Ingest advisory lock lost because Postgres client connection ended unexpectedly"));
  });

  let dbLocked = false;
  try {
    await client.connect();
    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [
      INGEST_ADVISORY_LOCK_KEY,
    ]);
    if (!rows[0]?.locked) {
      monitor.closing = true;
      return { acquired: false };
    }
    dbLocked = true;
    if (monitor.lostError) throw monitor.lostError;

    const workPromise = Promise.resolve().then(() => work(controller.signal));
    workPromise.catch(() => {});

    let value: T;
    try {
      value = await Promise.race([lockLostPromise, workPromise]);
    } catch (error) {
      if (monitor.lostError) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 100);
          timer.unref?.();
          workPromise.then(
            () => {
              clearTimeout(timer);
              resolve();
            },
            () => {
              clearTimeout(timer);
              resolve();
            },
          );
        });
      }
      throw error;
    }
    if (monitor.lostError) throw monitor.lostError;

    dbLocked = false;
    let unlocked = false;
    try {
      const unlockResult = await client.query<{ unlocked: boolean }>(
        "SELECT pg_advisory_unlock($1) AS unlocked",
        [INGEST_ADVISORY_LOCK_KEY],
      );
      unlocked = unlockResult.rows[0]?.unlocked === true;
    } catch (error) {
      logger.error("ingest_lock_unlock_failed", {
        lock_key: INGEST_ADVISORY_LOCK_KEY,
        error: serializeError(error),
      });
      const detail = error instanceof Error ? error.message : String(error);
      const unlockError = new Error(`Ingest advisory lock unlock failed: ${detail}`, { cause: error });
      controller.abort(unlockError);
      throw unlockError;
    }

    if (!unlocked) {
      const unlockError = new Error("Ingest advisory lock was no longer held on unlock");
      logger.error("ingest_lock_unlock_failed", {
        lock_key: INGEST_ADVISORY_LOCK_KEY,
        unlocked: false,
        error: serializeError(unlockError),
      });
      controller.abort(unlockError);
      throw unlockError;
    }

    if (monitor.lostError) throw monitor.lostError;
    monitor.closing = true;
    return { acquired: true, value };
  } finally {
    try {
      if (dbLocked && !monitor.lostError) {
        await client
          .query<{ unlocked: boolean }>("SELECT pg_advisory_unlock($1) AS unlocked", [INGEST_ADVISORY_LOCK_KEY])
          .then((res) => {
            if (res.rows[0]?.unlocked !== true) {
              logger.error("ingest_lock_unlock_failed", {
                lock_key: INGEST_ADVISORY_LOCK_KEY,
                unlocked: res.rows[0]?.unlocked ?? null,
                error: serializeError(new Error("Ingest advisory lock was no longer held on unlock")),
              });
            }
          })
          .catch((error) => {
            logger.error("ingest_lock_unlock_failed", {
              lock_key: INGEST_ADVISORY_LOCK_KEY,
              error: serializeError(error),
            });
          });
      }
    } finally {
      monitor.closing = true;
      await client.end().catch((error) => {
        logger.warn("ingest_lock_client_end_failed", { error: serializeError(error) });
      });
      current.locked = false;
    }
  }
}
