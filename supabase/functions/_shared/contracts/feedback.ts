export const FEEDBACK_TICKET_SCHEMA_VERSION = "feedback-ticket.v1" as const;

export const FEEDBACK_SOURCES = ["studio", "cli", "web"] as const;
export type FeedbackSource = (typeof FEEDBACK_SOURCES)[number];

export const FEEDBACK_CATEGORIES = ["bug", "feature", "model_request", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_STATUSES = ["open", "investigating", "resolved", "closed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_GITHUB_REPOS = ["evolocal/inferyard", "evolocal/website"] as const;
export type FeedbackGitHubRepo = (typeof FEEDBACK_GITHUB_REPOS)[number];

export const FEEDBACK_MAX_BODY_BYTES = 64 * 1024;
export const FEEDBACK_MAX_TICKETS_PER_HOUR = 10;

export const FEEDBACK_ATTACHMENTS_BUCKET = "feedback-attachments" as const;
export const MAX_FEEDBACK_ATTACHMENTS = 3;
export const MAX_FEEDBACK_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_FEEDBACK_MULTIPART_BYTES = 16 * 1024 * 1024;
export const MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN = 120;
export const FEEDBACK_ATTACHMENT_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
export type FeedbackAttachmentContentType = (typeof FEEDBACK_ATTACHMENT_CONTENT_TYPES)[number];

export const FEEDBACK_TITLE_MAX_LEN = 140;
export const FEEDBACK_DESCRIPTION_MAX_LEN = 4000;
export const FEEDBACK_ERROR_CODE_MAX_LEN = 120;
export const FEEDBACK_APP_VERSION_MAX_LEN = 64;
export const FEEDBACK_OS_PLATFORM_MAX_LEN = 64;
export const FEEDBACK_HARDWARE_LABEL_MAX_LEN = 160;
export const FEEDBACK_HARDWARE_CLASS_MAX_LEN = 120;
export const FEEDBACK_ADMIN_REPLY_MAX_LEN = 2000;

export interface FeedbackAttachment {
  path: string;
  filename: string;
  content_type: FeedbackAttachmentContentType;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

export interface ValidFeedbackTicket {
  schema_version: typeof FEEDBACK_TICKET_SCHEMA_VERSION;
  source: FeedbackSource;
  category: FeedbackCategory;
  title: string;
  description: string;
  error_code: string;
  app_version: string;
  os_platform: string;
  hardware_label: string;
  hardware_class: string;
  diagnostics: Record<string, unknown> | null;
}

const SINGLE_LINE_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const MULTILINE_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const SENSITIVE_KEY_RE =
  /^(?:authorization|proxy[_-]?authorization|cookie|set[_-]?cookie|api[_-]?key|apikey|x[_-]?api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|bearer[_-]?token|github[_-]?token|hf[_-]?token|openai[_-]?api[_-]?key|anthropic[_-]?api[_-]?key|secret|client[_-]?secret|password|passwd|private[_-]?key|service[_-]?role[_-]?key|supabase[_-]?key|token)$/i;

const SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]"],
  [/\b(Basic)\s+[A-Za-z0-9+/=]{8,}/gi, "$1 [REDACTED]"],
  [/\bsk-(?:proj-|ant-|live-|test-|svcacct-)?[A-Za-z0-9_-]{12,}(?![A-Za-z0-9_-])/g, "[REDACTED]"],
  [/\bhf_[A-Za-z0-9]{10,}\b/g, "[REDACTED]"],
  [/\b(?:gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?![A-Za-z0-9_-])/g, "[REDACTED]"],
  [/\b([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/g, "$1[REDACTED]:[REDACTED]@"],
];

const MAX_DIAGNOSTICS_DEPTH = 12;
const FORBIDDEN_DIAGNOSTICS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFeedbackSource(value: unknown): value is FeedbackSource {
  return value === "studio" || value === "cli" || value === "web";
}

function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return value === "bug" || value === "feature" || value === "model_request" || value === "other";
}

function hasSensitiveValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return false;
}

export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(SINGLE_LINE_CTRL_RE, "").trim();
}

export function sanitizeMultiline(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(MULTILINE_CTRL_RE, "").trim();
}

export function redactSecretString(value: string): string {
  let out = value;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function sanitizeDiagnosticsObject(value: object, depth: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [rawKey, rawVal] of Object.entries(value)) {
    const key = sanitizeSingleLine(rawKey);
    if (!key || FORBIDDEN_DIAGNOSTICS_KEYS.has(key)) continue;
    const sanitizedVal =
      SENSITIVE_KEY_RE.test(key) && hasSensitiveValue(rawVal)
        ? "[REDACTED]"
        : sanitizeDiagnosticsNode(rawVal, depth + 1);
    Object.defineProperty(out, key, {
      value: sanitizedVal,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function sanitizeDiagnosticsNode(value: unknown, depth: number): unknown {
  if (depth > MAX_DIAGNOSTICS_DEPTH) {
    return "[TRUNCATED]";
  }
  if (value === null || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/\r\n?/g, "\n").replace(MULTILINE_CTRL_RE, "");
    return redactSecretString(cleaned);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDiagnosticsNode(item, depth + 1));
  }
  if (typeof value === "object") {
    return sanitizeDiagnosticsObject(value, depth);
  }
  return null;
}

export function sanitizeDiagnostics(raw: unknown): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) {
    throw new Error("invalid_diagnostics");
  }
  return sanitizeDiagnosticsObject(raw, 0);
}

function reqSingleLine(obj: Record<string, unknown>, key: string, maxLen: number): string {
  const val = obj[key];
  if (typeof val !== "string") throw new Error(`invalid_${key}`);
  const cleaned = sanitizeSingleLine(val);
  const len = codePointLength(cleaned);
  if (len === 0 || len > maxLen) throw new Error(`invalid_${key}`);
  return cleaned;
}

function optSingleLine(obj: Record<string, unknown>, key: string, maxLen: number): string {
  const val = obj[key];
  if (val === undefined) return "";
  if (typeof val !== "string") throw new Error(`invalid_${key}`);
  const cleaned = sanitizeSingleLine(val);
  if (codePointLength(cleaned) > maxLen) throw new Error(`invalid_${key}`);
  return cleaned;
}

function optMultiline(obj: Record<string, unknown>, key: string, maxLen: number): string {
  const val = obj[key];
  if (val === undefined) return "";
  if (typeof val !== "string") throw new Error(`invalid_${key}`);
  const cleaned = sanitizeMultiline(val);
  if (codePointLength(cleaned) > maxLen) throw new Error(`invalid_${key}`);
  return cleaned;
}

export function parseFeedbackTicket(raw: unknown): ValidFeedbackTicket {
  if (!isRecord(raw)) {
    throw new Error("invalid_payload");
  }
  if (raw.schema_version !== FEEDBACK_TICKET_SCHEMA_VERSION) {
    throw new Error("unsupported_schema_version");
  }

  const source = raw.source;
  if (!isFeedbackSource(source)) {
    throw new Error("invalid_source");
  }
  const category = raw.category;
  if (!isFeedbackCategory(category)) {
    throw new Error("invalid_category");
  }

  return {
    schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
    source,
    category,
    title: reqSingleLine(raw, "title", FEEDBACK_TITLE_MAX_LEN),
    description: optMultiline(raw, "description", FEEDBACK_DESCRIPTION_MAX_LEN),
    error_code: optSingleLine(raw, "error_code", FEEDBACK_ERROR_CODE_MAX_LEN),
    app_version: optSingleLine(raw, "app_version", FEEDBACK_APP_VERSION_MAX_LEN),
    os_platform: optSingleLine(raw, "os_platform", FEEDBACK_OS_PLATFORM_MAX_LEN),
    hardware_label: optSingleLine(raw, "hardware_label", FEEDBACK_HARDWARE_LABEL_MAX_LEN),
    hardware_class: optSingleLine(raw, "hardware_class", FEEDBACK_HARDWARE_CLASS_MAX_LEN),
    diagnostics: sanitizeDiagnostics(raw.diagnostics),
  };
}

export function defaultGitHubRepoForSource(source: FeedbackSource): FeedbackGitHubRepo {
  switch (source) {
    case "web":
      return "evolocal/website";
    case "studio":
    case "cli":
      return "evolocal/inferyard";
    default: {
      const _exhaustive: never = source;
      return _exhaustive;
    }
  }
}
