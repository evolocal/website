import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const MIGRATION_LOCK_KEY = 7_312_577_411;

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

export async function runMigrations(connectionString: string, migrationsFolder: string) {
  assertSessionPoolerConnectionString(connectionString);
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
    await migrate(drizzle({ client }), { migrationsFolder });
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);
    } finally {
      await client.end();
    }
  }
}
