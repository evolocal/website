import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

const DEFAULT_N = 32_768;
const DEFAULT_R = 8;
const DEFAULT_P = 1;
const MIN_N = 1024;
const MAX_N = 1 << 20;
const MIN_R = 1;
const MAX_R = 32;
const MIN_P = 1;
const MAX_P = 16;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const MAX_MEMORY_BYTES = 160 * 1024 * 1024;

const STRICT_POS_INT_RE = /^[1-9]\d*$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

function scrypt(
  password: string,
  salt: Buffer,
  keyLength: number,
  params: ScryptParams,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      keyLength,
      { N: params.N, r: params.r, p: params.p, maxmem: MAX_MEMORY_BYTES },
      (error, derived) => (error ? reject(error) : resolve(derived)),
    );
  });
}

function parseStrictPosInt(raw: string): number | null {
  if (!STRICT_POS_INT_RE.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

function parseScryptParams(nRaw: string, rRaw: string, pRaw: string): ScryptParams | null {
  const N = parseStrictPosInt(nRaw);
  const r = parseStrictPosInt(rRaw);
  const p = parseStrictPosInt(pRaw);
  if (N === null || r === null || p === null) return null;
  if (N < MIN_N || N > MAX_N || (N & (N - 1)) !== 0) return null;
  if (r < MIN_R || r > MAX_R) return null;
  if (p < MIN_P || p > MAX_P) return null;
  if (128 * r * (N + p + 2) > MAX_MEMORY_BYTES) return null;
  return { N, r, p };
}

function decodeCanonicalBase64Url(raw: string, expectedBytes: number): Buffer | null {
  if (!BASE64URL_RE.test(raw)) return null;
  const buf = Buffer.from(raw, "base64url");
  if (buf.length !== expectedBytes) return null;
  if (buf.toString("base64url") !== raw) return null;
  return buf;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(password, salt, KEY_LENGTH, { N: DEFAULT_N, r: DEFAULT_R, p: DEFAULT_P });
  return [
    "scrypt",
    DEFAULT_N,
    DEFAULT_R,
    DEFAULT_P,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 6) return false;
  const [scheme, nRaw, rRaw, pRaw, saltRaw, keyRaw] = parts;
  if (
    scheme !== "scrypt" ||
    nRaw === undefined ||
    rRaw === undefined ||
    pRaw === undefined ||
    saltRaw === undefined ||
    keyRaw === undefined
  ) {
    return false;
  }
  const params = parseScryptParams(nRaw, rRaw, pRaw);
  if (!params) return false;
  const salt = decodeCanonicalBase64Url(saltRaw, SALT_LENGTH);
  const expected = decodeCanonicalBase64Url(keyRaw, KEY_LENGTH);
  if (!salt || !expected) return false;
  const actual = await scrypt(password, salt, KEY_LENGTH, params);
  return timingSafeEqual(expected, actual);
}
