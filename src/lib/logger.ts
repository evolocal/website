export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

export interface SerializedError {
  name: string;
  message: string;
  code?: string;
  status?: number;
  cause?: SerializedError | string;
  stack?: string;
}

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  child(extraFields: LogFields): Logger;
}

const REDACTED = "[REDACTED]";
const MAX_DEPTH = 6;
const MAX_CAUSE_DEPTH = 3;
const MAX_STACK_LINES = 8;
const MAX_STACK_CHARS = 1200;
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

const SECRET_KEY_NAMES = new Set([
  "authorization",
  "apikey",
  "api_key",
  "password",
  "passwd",
  "pwd",
  "secret",
  "cookie",
  "set_cookie",
  "service_role",
  "service_role_key",
  "private_key",
  "client_secret",
  "access_token",
  "refresh_token",
  "id_token",
  "bearer_token",
  "session_token",
  "auth_token",
]);

function normalizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function isSecretKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (!normalized) return false;
  if (SECRET_KEY_NAMES.has(normalized)) return true;
  const parts = normalized.split("_");
  for (const part of parts) {
    if (
      part === "authorization" ||
      part === "apikey" ||
      part === "password" ||
      part === "passwd" ||
      part === "secret" ||
      part === "cookie"
    ) {
      return true;
    }
  }
  if (
    normalized.includes("api_key") ||
    normalized.includes("service_role") ||
    normalized.includes("private_key")
  ) {
    return true;
  }
  return parts[parts.length - 1] === "token";
}

export function safeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return redactString(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return redactString(rawUrl.split(/[?#]/, 1)[0] ?? "");
  }
}

export function redactString(input: string): string {
  return input
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{4,}/gi, `$1${REDACTED}`)
    .replace(/\b(Basic\s+)[A-Za-z0-9+/=]{4,}/gi, `$1${REDACTED}`)
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)([^/\s@]+)(@)/gi, `$1${REDACTED}$3`)
    .replace(/\bgithub_pat_[A-Za-z0-9_]{4,}\b/g, REDACTED)
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{4,}\b/g, REDACTED)
    .replace(/\bhf_[A-Za-z0-9]{4,}\b/g, REDACTED)
    .replace(/\bsb_secret_[A-Za-z0-9_-]{4,}\b/g, REDACTED)
    .replace(/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{6,}\b/g, REDACTED)
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, REDACTED)
    .replace(
      /(\b(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|service[_-]?role(?:[_-]?key)?|password|secret)\s*=\s*)([^\s&;,"']+)/gi,
      `$1${REDACTED}`,
    );
}

function formatBoundedStack(stack: string): string {
  const lines = stack.split(/\r?\n/).slice(0, MAX_STACK_LINES).map(redactString);
  const joined = lines.join("\n");
  if (joined.length <= MAX_STACK_CHARS) return joined;
  return `${joined.slice(0, MAX_STACK_CHARS - 3)}...`;
}

export function serializeError(err: unknown, depth = 0): SerializedError {
  if (err instanceof Error) {
    const out: SerializedError = {
      name: err.name || "Error",
      message: redactString(err.message || ""),
    };
    const record = err as Error & { code?: unknown; status?: unknown; cause?: unknown };
    if (typeof record.code === "string" && record.code.trim()) {
      out.code = record.code.trim();
    } else if (typeof record.code === "number" && Number.isFinite(record.code)) {
      out.code = String(record.code);
    }
    if (typeof record.status === "number" && Number.isFinite(record.status)) {
      out.status = record.status;
    }
    if (record.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
      out.cause =
        record.cause instanceof Error ||
        (typeof record.cause === "object" && record.cause !== null && "message" in record.cause)
          ? serializeError(record.cause, depth + 1)
          : redactString(safeFallbackString(record.cause));
    }
    if (typeof err.stack === "string" && err.stack.trim()) {
      out.stack = formatBoundedStack(err.stack);
    }
    return out;
  }

  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : "Error";
    const message =
      typeof record.message === "string"
        ? redactString(record.message)
        : redactString(safeFallbackString(record));
    const out: SerializedError = { name, message };
    if (typeof record.code === "string" && record.code.trim()) {
      out.code = record.code.trim();
    } else if (typeof record.code === "number" && Number.isFinite(record.code)) {
      out.code = String(record.code);
    }
    if (typeof record.status === "number" && Number.isFinite(record.status)) {
      out.status = record.status;
    }
    if (record.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
      out.cause =
        record.cause instanceof Error ||
        (typeof record.cause === "object" && record.cause !== null && "message" in record.cause)
          ? serializeError(record.cause, depth + 1)
          : redactString(safeFallbackString(record.cause));
    }
    return out;
  }

  return {
    name: "Error",
    message: redactString(safeString(err)),
  };
}

function safeString(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

function safeFallbackString(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    const serialized = JSON.stringify(redactValue(value));
    if (typeof serialized === "string") return serialized;
  } catch {
    // Fall through to safe string conversion.
  }
  return safeString(value);
}

export function redactValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "symbol" || typeof value === "function") return String(value);
  if (value instanceof Error) return serializeError(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  if (value instanceof URL) return redactString(value.toString());
  if (depth >= MAX_DEPTH) return "[MaxDepth]";

  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, depth + 1, seen));
    }

    if (typeof Headers !== "undefined" && value instanceof Headers) {
      const out: Record<string, string> = {};
      value.forEach((headerVal, headerKey) => {
        out[headerKey] = isSecretKey(headerKey) ? REDACTED : redactString(headerVal);
      });
      return out;
    }

    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined) continue;
      out[key] = isSecretKey(key) ? REDACTED : redactValue(entry, depth + 1, seen);
    }
    return out;
  }

  return redactString(String(value));
}

function readHeaderValue(
  headers: Headers | Record<string, string | string[] | undefined> | null | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    return headers.get(name);
  }
  const target = name.toLowerCase();
  for (const [key, raw] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (Array.isArray(raw)) return raw[0] ?? null;
    return typeof raw === "string" ? raw : null;
  }
  return null;
}

function sanitizeRequestId(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!SAFE_REQUEST_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function generateRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function resolveRequestId(
  headers?: Headers | Record<string, string | string[] | undefined> | null,
): string {
  const cfRay = sanitizeRequestId(readHeaderValue(headers, "cf-ray"));
  if (cfRay) return cfRay;
  const xRequestId = sanitizeRequestId(readHeaderValue(headers, "x-request-id"));
  if (xRequestId) return xRequestId;
  return generateRequestId();
}

export function withRequestId(response: Response, requestId: string): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Request-Id", sanitizeRequestId(requestId) ?? generateRequestId());
  const body =
    response.status === 204 || response.status === 205 || response.status === 304
      ? null
      : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Prefer performance.timeOrigin + performance.now() when available so Next.js 16 Cache Components
// prerendering does not treat telemetry timestamps as uncached current-time reads.
function isoTimestamp(): string {
  if (
    typeof performance !== "undefined" &&
    typeof performance.timeOrigin === "number" &&
    performance.timeOrigin > 1_000_000_000_000 &&
    typeof performance.now === "function"
  ) {
    return new Date(Math.round(performance.timeOrigin + performance.now())).toISOString();
  }
  return new Date().toISOString();
}

function emitLog(level: LogLevel, component: string, event: string, fields: LogFields): void {
  const record: Record<string, unknown> = {
    ts: isoTimestamp(),
    level,
    component,
    event,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (key === "ts" || key === "level" || key === "component" || key === "event" || value === undefined) {
      continue;
    }
    record[key] = isSecretKey(key) ? REDACTED : redactValue(value);
  }
  const line = JSON.stringify(record);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else if (level === "debug") console.debug(line);
  else console.log(line);
}

export function createLogger(component: string, baseFields: LogFields = {}): Logger {
  const log = (level: LogLevel, event: string, fields?: LogFields) => {
    emitLog(level, component, event, fields ? { ...baseFields, ...fields } : baseFields);
  };

  return {
    debug: (event, fields) => log("debug", event, fields),
    info: (event, fields) => log("info", event, fields),
    warn: (event, fields) => log("warn", event, fields),
    error: (event, fields) => log("error", event, fields),
    child: (extraFields) => createLogger(component, { ...baseFields, ...extraFields }),
  };
}
