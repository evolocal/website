import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  readAdminId,
  sealAdminId,
} from "@/modules/admin-auth/token";

const VALID_SECRET = "0123456789abcdef0123456789abcdef-super-secret";
const OTHER_SECRET = "fedcba9876543210fedcba9876543210-other-secret";

function encryptCustomPayload(payload: unknown, secret: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = Buffer.from(
    hkdfSync("sha256", Buffer.from(secret, "utf8"), salt, Buffer.from("lah_session:v1:aes-256-gcm", "utf8"), 32),
  );
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("lah_session:v1", "utf8"));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), "utf8")), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${Buffer.concat([salt, iv, tag, ciphertext]).toString("base64url")}`;
}

describe("admin-auth/token", () => {
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.SESSION_SECRET = VALID_SECRET;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = originalSecret;
    }
  });

  it("exports stable cookie name and 7-day TTL", () => {
    expect(SESSION_COOKIE).toBe("lah_session");
    expect(SESSION_TTL_SECONDS).toBe(60 * 60 * 24 * 7);
  });

  it("round-trips admin IDs with unique randomized tokens per seal", async () => {
    const tokenA = await sealAdminId(42);
    const tokenB = await sealAdminId(42);
    expect(tokenA).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(tokenB).not.toBe(tokenA);
    expect(await readAdminId(tokenA)).toBe(42);
    expect(await readAdminId(tokenB)).toBe(42);

    const maxSafe = await sealAdminId(Number.MAX_SAFE_INTEGER);
    expect(await readAdminId(maxSafe)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("rejects tokens sealed with a different secret", async () => {
    const token = await sealAdminId(7);
    process.env.SESSION_SECRET = OTHER_SECRET;
    expect(await readAdminId(token)).toBeNull();
  });

  it("rejects tampered salt, IV, auth tag, ciphertext, prefix, or non-canonical base64url", async () => {
    const token = await sealAdminId(99);
    const body = token.slice(3);
    const bytes = Buffer.from(body, "base64url");

    for (const offset of [0, 16, 28, bytes.length - 1]) {
      const mutated = Buffer.from(bytes);
      mutated[offset] = mutated[offset]! ^ 0x01;
      expect(await readAdminId(`v1.${mutated.toString("base64url")}`)).toBeNull();
    }

    expect(await readAdminId(`v2.${body}`)).toBeNull();
    expect(await readAdminId(token.slice(0, -1))).toBeNull();
    expect(await readAdminId(`${token}A`)).toBeNull();
  });

  it("enforces strict expiration boundaries", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T00:00:00.000Z"));

    const token = await sealAdminId(5);
    expect(await readAdminId(token)).toBe(5);

    vi.advanceTimersByTime((SESSION_TTL_SECONDS - 1) * 1000);
    expect(await readAdminId(token)).toBe(5);

    vi.advanceTimersByTime(1000);
    expect(await readAdminId(token)).toBeNull();

    vi.advanceTimersByTime(60_000);
    expect(await readAdminId(token)).toBeNull();
  });

  it("rejects missing or short SESSION_SECRET (< 32 chars)", async () => {
    delete process.env.SESSION_SECRET;
    await expect(sealAdminId(1)).rejects.toThrow(/SESSION_SECRET/);
    expect(await readAdminId("v1.abc")).toBeNull();

    process.env.SESSION_SECRET = "a".repeat(31);
    await expect(sealAdminId(1)).rejects.toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = VALID_SECRET;
    const token = await sealAdminId(1);
    process.env.SESSION_SECRET = "a".repeat(31);
    expect(await readAdminId(token)).toBeNull();
  });

  it("rejects malformed inputs and invalid adminId or exp payloads", async () => {
    await expect(sealAdminId(Number.NaN)).rejects.toThrow();
    await expect(sealAdminId(Number.POSITIVE_INFINITY)).rejects.toThrow();
    await expect(sealAdminId(1.5)).rejects.toThrow();

    for (const bad of [undefined, "", "not-a-token", "v1.", "v1.!!!", "v1.AAAA"]) {
      expect(await readAdminId(bad)).toBeNull();
    }

    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    expect(await readAdminId(encryptCustomPayload({ adminId: 1.5, exp: futureExp }, VALID_SECRET))).toBeNull();
    expect(await readAdminId(encryptCustomPayload({ adminId: "1", exp: futureExp }, VALID_SECRET))).toBeNull();
    expect(await readAdminId(encryptCustomPayload({ adminId: 1, exp: "soon" }, VALID_SECRET))).toBeNull();
    expect(await readAdminId(encryptCustomPayload({ adminId: 1 }, VALID_SECRET))).toBeNull();
  });
});
