// @ts-check
import { readFileSync, statSync } from "node:fs";

export const INFERYARD_FEEDBACK_SOURCES = /** @type {const} */ (["studio", "cli"]);
export const FEEDBACK_STATUSES = /** @type {const} */ (["open", "investigating", "resolved", "closed"]);
export const REPLYABLE_FEEDBACK_STATUSES = /** @type {const} */ (["open", "investigating"]);
export const FEEDBACK_CATEGORIES = /** @type {const} */ (["bug", "feature", "model_request", "other"]);

export const DEFAULT_FEEDBACK_OUT_DIR = ".feedback-triage";
export const DEFAULT_SUPABASE_PROJECT_NAME = "local-ai";
export const DEFAULT_PULL_LIMIT = 50;
export const MAX_PULL_LIMIT = 200;
export const MAX_ADMIN_REPLY_LENGTH = 2000;

const MAX_REPLY_FILE_BYTES = 1024 * 1024;
const PROJECT_REF_RE = /^[a-z0-9]{16,32}$/;
const SUPABASE_URL_REF_RE = /^https?:\/\/([a-z0-9]{16,32})\.supabase\.co(?:\/.*)?$/i;
const INFERYARD_ISSUE_URL_RE = /^https:\/\/github\.com\/evolocal\/inferyard\/issues\/([1-9]\d*)\/?$/;
const GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export const SOURCE_SET = new Set(INFERYARD_FEEDBACK_SOURCES);
export const STATUS_SET = new Set(FEEDBACK_STATUSES);
export const CATEGORY_SET = new Set(FEEDBACK_CATEGORIES);

/**
 * @param {unknown} raw
 * @param {string} label
 */
export function parsePositiveInt(raw, label) {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^[1-9]\d*$/.test(text)) {
    throw new Error(`${label} 必须为正整数，收到：${String(raw)}`);
  }
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error(`${label} 超出安全整数范围：${text}`);
  }
  return n;
}

/** @param {string} raw */
export function parseCsvList(raw) {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** @param {string} raw */
export function validateProjectRef(raw) {
  const trimmed = raw.trim().toLowerCase();
  if (!PROJECT_REF_RE.test(trimmed)) {
    throw new Error(`无效的 Supabase project ref：${raw}`);
  }
  return trimmed;
}

/** @param {string | undefined} rawUrl */
export function extractProjectRefFromUrl(rawUrl) {
  if (!rawUrl) return null;
  const match = SUPABASE_URL_REF_RE.exec(rawUrl.trim());
  return match ? match[1].toLowerCase() : null;
}

/** @param {string} raw */
export function parseInferYardIssueUrl(raw) {
  const match = INFERYARD_ISSUE_URL_RE.exec(raw.trim());
  if (!match) {
    throw new Error(
      "--issue-url 必须指向 evolocal/inferyard 仓库，例如 https://github.com/evolocal/inferyard/issues/123",
    );
  }
  const issueNumber = parsePositiveInt(match[1], "GitHub Issue 编号");
  return {
    repo: /** @type {const} */ ("evolocal/inferyard"),
    issueNumber,
    url: `https://github.com/evolocal/inferyard/issues/${issueNumber}`,
  };
}

/** @param {string} raw */
export function validateGitHubLogin(raw) {
  const trimmed = raw.trim();
  if (!GITHUB_LOGIN_RE.test(trimmed)) {
    throw new Error(
      `--replied-by 必须为有效的 GitHub 用户名（不含 @，1-39 位字母、数字或连字符，且以字母或数字开头）：${raw}`,
    );
  }
  return trimmed;
}

/** @param {string} raw */
export function normalizeAdminReply(raw) {
  if (typeof raw !== "string") {
    throw new Error("管理员回复必须为文本");
  }
  if (raw.includes("\0")) {
    throw new Error("管理员回复不能包含空字符 (NUL)");
  }
  const normalized = raw.replace(/\r\n?/g, "\n").trim();
  const length = Array.from(normalized).length;
  if (length === 0) {
    throw new Error("管理员回复不能为空");
  }
  if (length > MAX_ADMIN_REPLY_LENGTH) {
    throw new Error(`管理员回复长度不能超过 ${MAX_ADMIN_REPLY_LENGTH} 字（当前 ${length} 字）`);
  }
  return normalized;
}

/** @param {string} filePath */
export function readReplyFile(filePath) {
  const trimmedPath = filePath.trim();
  if (!trimmedPath) {
    throw new Error("--reply-file 路径不能为空");
  }
  /** @type {Buffer} */
  let rawBytes;
  try {
    const stat = statSync(trimmedPath);
    if (stat.isDirectory()) {
      throw new Error("目标路径是目录而非文件");
    }
    if (stat.isFile() && stat.size > MAX_REPLY_FILE_BYTES) {
      throw new Error(`文件过大（超过 ${MAX_REPLY_FILE_BYTES} 字节）`);
    }
    rawBytes = readFileSync(trimmedPath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`无法读取 --reply-file (${trimmedPath})：${message}`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
  } catch {
    throw new Error(`--reply-file (${trimmedPath}) 不是有效的 UTF-8 文本文件`);
  }
}
