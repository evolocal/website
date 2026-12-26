import { eq } from "drizzle-orm";

import { admins, type Database } from "@/db";

import { hashPassword, verifyPassword } from "./password";

const DUMMY_HASH = `scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$${"A".repeat(86)}`;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function ensureInitialAdmin(db: Database, credentials: { email: string; password: string }) {
  const existing = await db.select({ id: admins.id }).from(admins).limit(1);
  if (existing.length > 0) return "unchanged" as const;
  await upsertAdmin(db, credentials);
  return "created" as const;
}

export async function upsertAdmin(db: Database, credentials: { email: string; password: string }) {
  const email = normalizeEmail(credentials.email);
  if (!email || !credentials.password) {
    throw new Error("管理员邮箱和密码都不能为空");
  }
  const passwordHash = await hashPassword(credentials.password);
  const found = await db.select({ id: admins.id }).from(admins).where(eq(admins.email, email)).limit(1);
  if (found.length > 0 && found[0]) {
    await db.update(admins).set({ passwordHash }).where(eq(admins.id, found[0].id));
    return "updated" as const;
  }
  await db.insert(admins).values({ email, passwordHash });
  return "created" as const;
}

export async function verifyAdminCredentials(
  db: Database,
  credentials: { email: string; password: string },
): Promise<number | null> {
  const found = await db
    .select({ id: admins.id, passwordHash: admins.passwordHash })
    .from(admins)
    .where(eq(admins.email, normalizeEmail(credentials.email)))
    .limit(1);
  const admin = found[0];
  const ok = await verifyPassword(credentials.password, admin?.passwordHash ?? DUMMY_HASH);
  return ok && admin ? admin.id : null;
}
