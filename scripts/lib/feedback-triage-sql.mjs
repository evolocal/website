// @ts-check
import {
  CATEGORY_SET,
  FEEDBACK_STATUSES,
  INFERYARD_FEEDBACK_SOURCES,
  REPLYABLE_FEEDBACK_STATUSES,
  SOURCE_SET,
  STATUS_SET,
  normalizeAdminReply,
  parsePositiveInt,
  validateGitHubLogin,
  validateProjectRef,
} from "./feedback-triage-validators.mjs";

/** @param {string} value */
function pgText(value) {
  if (/[\r\n\\]/.test(value)) {
    const escaped = value
      .replaceAll("\\", "\\\\")
      .replaceAll("'", "''")
      .replaceAll("\r", "\\r")
      .replaceAll("\n", "\\n");
    return `E'${escaped}'`;
  }
  return `'${value.replaceAll("'", "''")}'`;
}

/** @param {{ statuses: string[]; sources: string[]; categories: string[]; limit: number }} options */
export function buildPullFeedbackSql(options) {
  const sourceList = options.sources.map((s) => pgText(s)).join(", ");
  const whereClauses = [`ft."source" IN (${sourceList})`];
  if (options.statuses.length > 0 && options.statuses.length < FEEDBACK_STATUSES.length) {
    whereClauses.push(`ft."status" IN (${options.statuses.map((s) => pgText(s)).join(", ")})`);
  }
  if (options.categories.length > 0) {
    whereClauses.push(`ft."category" IN (${options.categories.map((c) => pgText(c)).join(", ")})`);
  }

  return [
    "SELECT",
    '  ft."id", ft."schema_version", ft."source", ft."category", ft."status",',
    '  ft."title", ft."description", ft."error_code", ft."app_version",',
    '  ft."os_platform", ft."hardware_label", ft."hardware_class", ft."diagnostics",',
    '  ft."attachments",',
    '  ft."admin_reply", ft."admin_replied_at", ft."admin_replied_by",',
    '  ft."github_issue_repo", ft."github_issue_number", ft."github_issue_url",',
    '  COALESCE(up."github_login", \'unknown\') AS "github_login",',
    '  ft."created_at", ft."updated_at"',
    'FROM "public"."feedback_tickets" ft',
    'LEFT JOIN "public"."user_profiles" up ON up."user_id" = ft."user_id"',
    `WHERE ${whereClauses.join(" AND ")}`,
    'ORDER BY ft."created_at" DESC, ft."id" DESC',
    `LIMIT ${options.limit};`,
    "",
  ].join("\n");
}

/** @param {{ ids: number[]; issueUrl?: { repo: string; issueNumber: number; url: string } }} options */
export function buildMarkInvestigatingSql(options) {
  if (options.ids.length === 0) throw new Error("拒绝生成无 ID 的 UPDATE SQL");
  if (options.issueUrl && options.ids.length > 1) {
    throw new Error("--issue-url 仅允许在传入单个 --id 时使用，避免多个工单误绑同一 Issue");
  }
  const setClauses = ['"status" = \'investigating\'', '"updated_at" = now()'];
  if (options.issueUrl) {
    setClauses.push(`"github_issue_repo" = ${pgText(options.issueUrl.repo)}`);
    setClauses.push(`"github_issue_number" = ${options.issueUrl.issueNumber}`);
    setClauses.push(`"github_issue_url" = ${pgText(options.issueUrl.url)}`);
  }
  const allowedSources = INFERYARD_FEEDBACK_SOURCES.map((s) => pgText(s)).join(", ");
  return [
    'UPDATE "public"."feedback_tickets"',
    `SET ${setClauses.join(", ")}`,
    `WHERE "id" IN (${options.ids.join(", ")})`,
    `  AND "source" IN (${allowedSources})`,
    '  AND "status" = \'open\'',
    'RETURNING "id", "status", "source", "github_issue_url", "updated_at";',
    "",
  ].join("\n");
}

/**
 * @param {"resolve" | "reply"} mode
 * @param {{ ids: number[]; reply: string; repliedBy?: string; issueUrl?: { repo: string; issueNumber: number; url: string } }} options
 */
function buildReplyUpdateSql(mode, options) {
  if (options.ids.length === 0) throw new Error("拒绝生成无 ID 的 UPDATE SQL");
  if (options.issueUrl && options.ids.length > 1) {
    throw new Error("--issue-url 仅允许在传入单个 --id 时使用，避免多个工单误绑同一 Issue");
  }
  const reply = normalizeAdminReply(options.reply);
  const repliedBy = options.repliedBy ? validateGitHubLogin(options.repliedBy) : undefined;

  const setClauses = [];
  if (mode === "resolve") {
    setClauses.push('"status" = \'resolved\'');
  }
  setClauses.push(`"admin_reply" = ${pgText(reply)}`);
  setClauses.push('"admin_replied_at" = now()');
  setClauses.push('"updated_at" = now()');
  if (repliedBy) {
    setClauses.push(`"admin_replied_by" = ${pgText(repliedBy)}`);
  }
  if (options.issueUrl) {
    setClauses.push(`"github_issue_repo" = ${pgText(options.issueUrl.repo)}`);
    setClauses.push(`"github_issue_number" = ${options.issueUrl.issueNumber}`);
    setClauses.push(`"github_issue_url" = ${pgText(options.issueUrl.url)}`);
  }

  const allowedSources = INFERYARD_FEEDBACK_SOURCES.map((s) => pgText(s)).join(", ");
  const allowedStatuses = REPLYABLE_FEEDBACK_STATUSES.map((s) => pgText(s)).join(", ");
  return [
    'UPDATE "public"."feedback_tickets"',
    `SET ${setClauses.join(", ")}`,
    `WHERE "id" IN (${options.ids.join(", ")})`,
    `  AND "source" IN (${allowedSources})`,
    `  AND "status" IN (${allowedStatuses})`,
    'RETURNING "id", "status", "source", "admin_reply", "admin_replied_at", "admin_replied_by", "github_issue_url", "updated_at";',
    "",
  ].join("\n");
}

/** @param {{ ids: number[]; reply: string; repliedBy?: string; issueUrl?: { repo: string; issueNumber: number; url: string } }} options */
export function buildResolveFeedbackSql(options) {
  return buildReplyUpdateSql("resolve", options);
}

/** @param {{ ids: number[]; reply: string; repliedBy?: string; issueUrl?: { repo: string; issueNumber: number; url: string } }} options */
export function buildReplyFeedbackSql(options) {
  return buildReplyUpdateSql("reply", options);
}

/** @param {string | null | undefined} rawVersion */
export function parseSupabaseMajorVersion(rawVersion) {
  if (typeof rawVersion !== "string") return null;
  const match = rawVersion.match(/\bv?(\d+)\.\d+\.\d+\b/);
  if (!match) return null;
  const major = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(major) ? major : null;
}

/**
 * @param {{
 *   workdir: string;
 *   sqlPath: string;
 *   mode: "read-only" | "write";
 *   cliMajorVersion?: number | null;
 * }} options
 */
export function buildSupabaseDbQueryArgs(options) {
  if (options.mode !== "read-only" && options.mode !== "write") {
    throw new Error(`非法的 Supabase 查询模式：${String(options.mode)}`);
  }
  const isLegacyV2 =
    typeof options.cliMajorVersion === "number" &&
    Number.isFinite(options.cliMajorVersion) &&
    options.cliMajorVersion < 3;
  if (isLegacyV2) {
    return ["db", "query", "--linked", "--workdir", options.workdir, "-o", "json", "-f", options.sqlPath];
  }
  const modeFlag = options.mode === "read-only" ? "--read-only" : "--yes";
  return ["db", "query", "--remote", modeFlag, "--workdir", options.workdir, "-o", "json", "-f", options.sqlPath];
}

/** @param {string} rawStdout */
export function parseSupabaseQueryRows(rawStdout) {
  const trimmed = rawStdout.trim();
  if (!trimmed) return [];
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`无法解析 Supabase CLI JSON 输出：${err instanceof Error ? err.message : String(err)}`);
  }
  if (Array.isArray(parsed)) return /** @type {Record<string, unknown>[]} */ (parsed);
  if (parsed && typeof parsed === "object" && Array.isArray(/** @type {any} */ (parsed).rows)) {
    return /** @type {Record<string, unknown>[]} */ (/** @type {any} */ (parsed).rows);
  }
  throw new Error("Supabase CLI 返回了非预期的 JSON 结构（缺少 rows 数组）");
}

/**
 * @param {string} rawStdout
 * @param {string} projectName
 */
export function parseProjectRefFromProjectsList(rawStdout, projectName) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(rawStdout.trim());
  } catch (err) {
    throw new Error(`无法解析 supabase projects list 输出：${err instanceof Error ? err.message : String(err)}`);
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray(/** @type {any} */ (parsed).projects)
      ? /** @type {unknown[]} */ (/** @type {any} */ (parsed).projects)
      : [];
  const target = projectName.trim().toLowerCase();
  const matches = list.filter((item) => {
    if (!item || typeof item !== "object") return false;
    const name = typeof /** @type {any} */ (item).name === "string" ? /** @type {any} */ (item).name : "";
    return name.trim().toLowerCase() === target;
  });
  if (matches.length === 0) {
    throw new Error(`未在已登录的 Supabase 项目中找到名为 "${projectName}" 的项目，请显式传入 --project-ref`);
  }
  if (matches.length > 1) {
    throw new Error(`存在多个名为 "${projectName}" 的 Supabase 项目，请显式传入 --project-ref`);
  }
  const first = /** @type {any} */ (matches[0]);
  const ref = typeof first.ref === "string" ? first.ref : typeof first.id === "string" ? first.id : "";
  return validateProjectRef(ref);
}

/** @param {unknown} v */
const asString = (v, fallback = "") => (typeof v === "string" ? v : fallback);
/** @param {unknown} v */
const asNullableString = (v) => (typeof v === "string" && v.length > 0 ? v : null);
/** @param {unknown} v */
const asNullableInt = (v) => (v === null || v === undefined || v === "" ? null : parsePositiveInt(v, "整数列"));

const ATTACHMENT_CONTENT_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/** @param {unknown} raw */
function normalizeAttachments(raw) {
  /** @type {unknown} */
  let list = raw;
  if (typeof raw === "string" && raw.trim().startsWith("[")) {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  /** @type {Array<{ path: string; filename: string; content_type: string; size_bytes: number; width: number | null; height: number | null }>} */
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = /** @type {Record<string, unknown>} */ (item);
    const path = typeof obj.path === "string" ? obj.path.trim() : "";
    const filename = typeof obj.filename === "string" ? obj.filename.trim() : "";
    const contentType = typeof obj.content_type === "string" ? obj.content_type : "";
    const sizeBytes = typeof obj.size_bytes === "number" ? obj.size_bytes : Number(obj.size_bytes);
    const width =
      obj.width === null || obj.width === undefined
        ? null
        : typeof obj.width === "number" && Number.isSafeInteger(obj.width) && obj.width > 0
          ? obj.width
          : null;
    const height =
      obj.height === null || obj.height === undefined
        ? null
        : typeof obj.height === "number" && Number.isSafeInteger(obj.height) && obj.height > 0
          ? obj.height
          : null;
    if (
      !path ||
      !filename ||
      !ATTACHMENT_CONTENT_TYPES.has(contentType) ||
      !Number.isSafeInteger(sizeBytes) ||
      sizeBytes <= 0
    ) {
      continue;
    }
    out.push({
      path,
      filename,
      content_type: contentType,
      size_bytes: sizeBytes,
      width,
      height,
    });
    if (out.length >= 3) break;
  }
  return out;
}

/** @param {Record<string, unknown>} row */
export function normalizePulledTicket(row) {
  const source = asString(row.source);
  if (!SOURCE_SET.has(/** @type {any} */ (source))) throw new Error(`数据库返回了非 InferYard 来源工单：source=${source}`);
  const category = asString(row.category);
  if (!CATEGORY_SET.has(/** @type {any} */ (category))) throw new Error(`数据库返回了未知分类：category=${category}`);
  const status = asString(row.status);
  if (!STATUS_SET.has(/** @type {any} */ (status))) throw new Error(`数据库返回了未知状态：status=${status}`);

  /** @type {Record<string, unknown> | null} */
  let diagnostics = null;
  if (row.diagnostics && typeof row.diagnostics === "object" && !Array.isArray(row.diagnostics)) {
    diagnostics = /** @type {Record<string, unknown>} */ (row.diagnostics);
  } else if (typeof row.diagnostics === "string" && row.diagnostics.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(row.diagnostics);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        diagnostics = /** @type {Record<string, unknown>} */ (parsed);
      }
    } catch {
      diagnostics = null;
    }
  }

  return {
    id: parsePositiveInt(row.id, "ticket.id"),
    schema_version: asString(row.schema_version, "feedback-ticket.v1"),
    source,
    category,
    status,
    title: asString(row.title),
    description: asString(row.description),
    error_code: asString(row.error_code),
    app_version: asString(row.app_version),
    os_platform: asString(row.os_platform),
    hardware_label: asString(row.hardware_label),
    hardware_class: asString(row.hardware_class),
    diagnostics,
    attachments: normalizeAttachments(row.attachments),
    admin_reply: asString(row.admin_reply),
    admin_replied_at: asNullableString(row.admin_replied_at),
    admin_replied_by: asNullableString(row.admin_replied_by),
    github_issue_repo: asNullableString(row.github_issue_repo),
    github_issue_number: asNullableInt(row.github_issue_number),
    github_issue_url: asNullableString(row.github_issue_url),
    github_login: asString(row.github_login, "unknown"),
    created_at: asString(row.created_at),
    updated_at: asString(row.updated_at),
  };
}

/** @param {Record<string, unknown>} row */
export function normalizeMarkedTicket(row) {
  const source = asString(row.source);
  const status = asString(row.status);
  if (!SOURCE_SET.has(/** @type {any} */ (source))) throw new Error(`更新结果包含非 InferYard 来源：${source}`);
  if (!STATUS_SET.has(/** @type {any} */ (status))) throw new Error(`更新结果包含未知状态：${status}`);
  return {
    id: parsePositiveInt(row.id, "updated.id"),
    status,
    source,
    github_issue_url: asNullableString(row.github_issue_url),
    updated_at: asString(row.updated_at),
  };
}

/** @param {Record<string, unknown>} row */
export function normalizeRepliedTicket(row) {
  const source = asString(row.source);
  const status = asString(row.status);
  if (!SOURCE_SET.has(/** @type {any} */ (source))) throw new Error(`更新结果包含非 InferYard 来源：${source}`);
  if (!STATUS_SET.has(/** @type {any} */ (status))) throw new Error(`更新结果包含未知状态：${status}`);
  return {
    id: parsePositiveInt(row.id, "updated.id"),
    status,
    source,
    admin_reply: asString(row.admin_reply),
    admin_replied_at: asNullableString(row.admin_replied_at),
    admin_replied_by: asNullableString(row.admin_replied_by),
    github_issue_url: asNullableString(row.github_issue_url),
    updated_at: asString(row.updated_at),
  };
}
