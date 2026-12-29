export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_TICKETS_PER_HOUR = 10;
export const FEEDBACK_SCHEMA_VERSION = "feedback-ticket.v1" as const;

export const FEEDBACK_SOURCES = new Set(["studio", "cli", "web"] as const);
export const FEEDBACK_CATEGORIES = new Set(["bug", "feature", "model_request", "other"] as const);

export type FeedbackSource = "studio" | "cli" | "web";
export type FeedbackCategory = "bug" | "feature" | "model_request" | "other";

export interface ValidFeedbackTicket {
  schema_version: "feedback-ticket.v1";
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

function codePointLength(value: string): number {
  return Array.from(value).length;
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
  if (raw.schema_version !== FEEDBACK_SCHEMA_VERSION) {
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
    schema_version: FEEDBACK_SCHEMA_VERSION,
    source,
    category,
    title: reqSingleLine(raw, "title", 140),
    description: optMultiline(raw, "description", 4000),
    error_code: optSingleLine(raw, "error_code", 120),
    app_version: optSingleLine(raw, "app_version", 64),
    os_platform: optSingleLine(raw, "os_platform", 64),
    hardware_label: optSingleLine(raw, "hardware_label", 160),
    hardware_class: optSingleLine(raw, "hardware_class", 120),
    diagnostics: sanitizeDiagnostics(raw.diagnostics),
  };
}
