import { scrypt as scryptCallback } from "node:crypto";
import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "@/modules/admin-auth/password";

function deriveScrypt(
  password: string,
  salt: Buffer,
  keyLen: number,
  options: { N: number; r: number; p: number; maxmem?: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLen, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

describe("admin-auth password hashing & strict scrypt parameter verification", () => {
  it("hashes and verifies passwords with default parameters and rejects wrong passwords", async () => {
    const stored = await hashPassword("correct-horse-battery-staple");
    expect(stored.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery-staple", stored)).toBe(true);
    expect(await verifyPassword("wrong-password", stored)).toBe(false);

    // Dummy hash used in admins.ts for constant-time missing-account verification must stay well-formed.
    const dummyHash = `scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$${"A".repeat(86)}`;
    expect(await verifyPassword("any-password", dummyHash)).toBe(false);
  });

  it("honors valid stored N/r/p parameters for cost-rotated hashes", async () => {
    const salt = Buffer.alloc(16, 7);
    const derived16k = await deriveScrypt("my-pass", salt, 64, { N: 16384, r: 8, p: 1 });
    const hash16k = [
      "scrypt",
      "16384",
      "8",
      "1",
      salt.toString("base64url"),
      derived16k.toString("base64url"),
    ].join("$");

    expect(await verifyPassword("my-pass", hash16k)).toBe(true);
    expect(await verifyPassword("other-pass", hash16k)).toBe(false);

    const derived4k = await deriveScrypt("rotated-pass", salt, 64, { N: 4096, r: 8, p: 2 });
    const hash4k = [
      "scrypt",
      "4096",
      "8",
      "2",
      salt.toString("base64url"),
      derived4k.toString("base64url"),
    ].join("$");
    expect(await verifyPassword("rotated-pass", hash4k)).toBe(true);
  });

  it("rejects corrupted, out-of-bounds, non-power-of-two, or memory-excessive N/r/p parameters", async () => {
    const stored = await hashPassword("correct-horse-battery-staple");
    const [, , , , saltPart, keyPart] = stored.split("$");

    const invalidParams: Array<[string, string, string]> = [
      ["CORRUPT", "NaN", "-999"],
      ["032768", "8", "1"],
      ["32768 ", "8", "1"],
      ["512", "8", "1"], // below MIN_N=1024
      ["2097152", "8", "1"], // above MAX_N=1<<20
      ["10000", "8", "1"], // not a power of 2
      ["16384", "0", "1"],
      ["16384", "33", "1"],
      ["16384", "8", "0"],
      ["16384", "8", "17"],
      ["1048576", "32", "1"], // exceeds MAX_MEMORY_BYTES (4 GiB)
    ];

    for (const [n, r, p] of invalidParams) {
      const candidate = ["scrypt", n, r, p, saltPart, keyPart].join("$");
      expect(await verifyPassword("correct-horse-battery-staple", candidate), candidate).toBe(false);
    }
  });

  it("rejects truncated derived keys, wrong salt lengths, and non-canonical base64url encodings", async () => {
    const salt = Buffer.alloc(16, 7);
    const derived1Byte = await deriveScrypt("my-pass", salt, 1, {
      N: 32768,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    const truncatedKeyHash = [
      "scrypt",
      "32768",
      "8",
      "1",
      salt.toString("base64url"),
      derived1Byte.toString("base64url"),
    ].join("$");
    expect(await verifyPassword("my-pass", truncatedKeyHash)).toBe(false);

    const shortSalt = Buffer.alloc(8, 3);
    const derivedShortSalt = await deriveScrypt("my-pass", shortSalt, 64, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const shortSaltHash = [
      "scrypt",
      "16384",
      "8",
      "1",
      shortSalt.toString("base64url"),
      derivedShortSalt.toString("base64url"),
    ].join("$");
    expect(await verifyPassword("my-pass", shortSaltHash)).toBe(false);

    const validKey = await deriveScrypt("my-pass", salt, 64, { N: 16384, r: 8, p: 1 });
    const paddedSaltHash = [
      "scrypt",
      "16384",
      "8",
      "1",
      `${salt.toString("base64url")}==`,
      validKey.toString("base64url"),
    ].join("$");
    expect(await verifyPassword("my-pass", paddedSaltHash)).toBe(false);

    // Non-canonical base64url with trailing non-zero padding bits ('B' vs 'A' on 16 zero bytes)
    const zeroSalt = Buffer.alloc(16, 0);
    const zeroSaltKey = await deriveScrypt("my-pass", zeroSalt, 64, { N: 16384, r: 8, p: 1 });
    const nonCanonicalSalt = `${"A".repeat(21)}B`;
    expect(Buffer.from(nonCanonicalSalt, "base64url").equals(zeroSalt)).toBe(true);
    const nonCanonicalHash = [
      "scrypt",
      "16384",
      "8",
      "1",
      nonCanonicalSalt,
      zeroSaltKey.toString("base64url"),
    ].join("$");
    expect(await verifyPassword("my-pass", nonCanonicalHash)).toBe(false);
  });
});
