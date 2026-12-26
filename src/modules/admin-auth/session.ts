import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";

import { admins, getDatabase } from "@/db";

import { SESSION_COOKIE, SESSION_TTL_SECONDS, readAdminId, sealAdminId } from "./token";

export async function createAdminSession(adminId: number) {
  const store = await cookies();
  store.set(SESSION_COOKIE, await sealAdminId(adminId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function destroyAdminSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const getCurrentAdminId = cache(async (): Promise<number | null> => {
  const store = await cookies();
  return readAdminId(store.get(SESSION_COOKIE)?.value);
});

export async function requireAdmin(): Promise<number> {
  const adminId = await getCurrentAdminId();
  if (adminId === null) redirect("/admin/login");
  const found = await getDatabase().select({ id: admins.id }).from(admins).where(eq(admins.id, adminId)).limit(1);
  if (found.length === 0) redirect("/admin/login");
  return adminId;
}
