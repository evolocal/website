import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "lah_session";

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const TOKEN_PREFIX = "v1.";
const AAD = Buffer.from("lah_session:v1", "utf8");
const HKDF_INFO = Buffer.from("lah_session:v1:aes-256-gcm", "utf8");
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const HEADER_BYTES = SALT_BYTES + IV_BYTES + TAG_BYTES;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

function sessionPassword(): string | null {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

function deriveKey(password: string, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(password, "utf8"), salt, HKDF_INFO, KEY_BYTES));
}

export async function sealAdminId(adminId: number): Promise<string> {
  const password = sessionPassword();
  if (!password) {
    throw new Error("SESSION_SECRET 未设置或短于 32 个字符，无法签发登录会话");
  }
  if (!Number.isSafeInteger(adminId)) {
    throw new Error("无效的管理员 ID，无法签发登录会话");
  }

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = deriveKey(password, salt);
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const plaintext = Buffer.from(JSON.stringify({ adminId, exp }), "utf8");

  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${TOKEN_PREFIX}${Buffer.concat([salt, iv, tag, ciphertext]).toString("base64url")}`;
}

export async function readAdminId(token: string | undefined): Promise<number | null> {
  const password = sessionPassword();
  if (!token || !password || !token.startsWith(TOKEN_PREFIX)) return null;

  const encoded = token.slice(TOKEN_PREFIX.length);
  if (!encoded || !BASE64URL_RE.test(encoded)) return null;

  const raw = Buffer.from(encoded, "base64url");
  if (raw.length <= HEADER_BYTES || raw.toString("base64url") !== encoded) return null;

  const salt = raw.subarray(0, SALT_BYTES);
  const iv = raw.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const tag = raw.subarray(SALT_BYTES + IV_BYTES, HEADER_BYTES);
  const ciphertext = raw.subarray(HEADER_BYTES);

  try {
    const key = deriveKey(password, salt);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");

    const data: unknown = JSON.parse(plaintext);
    if (!data || typeof data !== "object") return null;
    if (!("exp" in data) || typeof data.exp !== "number" || !Number.isFinite(data.exp)) return null;
    if (data.exp <= Math.floor(Date.now() / 1000)) return null;
    if (!("adminId" in data) || typeof data.adminId !== "number" || !Number.isSafeInteger(data.adminId)) return null;
    return data.adminId;
  } catch {
    return null;
  }
}
