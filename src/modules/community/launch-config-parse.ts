export const MAX_LAUNCH_COMMAND_TOKENS = 48;
export const MAX_LAUNCH_STARTUP_ARGS = 32;
export const MAX_LAUNCH_TOKEN_LEN = 256;
export const MAX_LAUNCH_ENV_ENTRIES = 8;
export const MAX_LAUNCH_ENV_VAL_LEN = 128;
export const MAX_LAUNCH_REQUEST_PARAMS = 8;
export const MAX_LAUNCH_REQ_PARAM_VAL_LEN = 64;

export type LaunchTuningSource =
  | "strata_auto"
  | "splash_auto"
  | "llama_cpp_auto"
  | "mlx_lm_auto"
  | "vllm_auto"
  | "inferyard_sweep"
  | "manual";
export type LaunchTuningAnswerClass = "exact" | "placement" | "nonrepeatable" | "quality";
export type LaunchTuningMode = "quick" | "thorough";

export interface LaunchTuningRecord {
  source: LaunchTuningSource;
  answer_class?: LaunchTuningAnswerClass;
  mode?: LaunchTuningMode;
  gain_pct?: number;
}

export interface LaunchConfigRecord {
  command?: string[];
  startup_args?: string[];
  context_size?: number | null;
  gpu_layers?: number | null;
  threads?: number | null;
  formal?: boolean;
  env?: Record<string, string>;
  request_params?: Record<string, string | number | boolean>;
  tuning?: LaunchTuningRecord;
}

const FORBIDDEN_CREDENTIAL_FLAGS = new Set([
  "--api-key",
  "--api_key",
  "--api-key-file",
  "-k",
  "--password",
  "--token",
  "--auth-token",
  "--bearer-token",
  "-hft",
  "--hf-token",
]);

const FORBIDDEN_STARTUP_FLAGS = new Set([
  "--port",
  "-p",
  "-c",
  "--ctx-size",
  "--context-length",
  "--max-model-len",
]);

const SECRET_KEY_SUBSTRINGS = [
  "KEY",
  "TOKEN",
  "SECRET",
  "PASSWORD",
  "PASSWD",
  "AUTH",
  "CREDENTIAL",
  "COOKIE",
  "PRIVATE",
  "BEARER",
] as const;

const BLOCKED_LOADER_ENV_KEYS = new Set([
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "DYLD_FRAMEWORK_PATH",
  "LD_PRELOAD",
  "PYTHONINSPECT",
  "PYTHONSTARTUP",
]);

const MODEL_FILE_EXTS = [".gguf", ".strata", ".safetensors", ".bin", ".mlx"] as const;
const UTF8_ENCODER = new TextEncoder();

const LAUNCH_ENV_KEY_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const LAUNCH_REQ_PARAM_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

const LAUNCH_TUNING_SOURCES = new Set<string>([
  "strata_auto",
  "splash_auto",
  "llama_cpp_auto",
  "mlx_lm_auto",
  "vllm_auto",
  "inferyard_sweep",
  "manual",
]);
const LAUNCH_TUNING_ANSWER_CLASSES = new Set<string>([
  "exact",
  "placement",
  "nonrepeatable",
  "quality",
]);
const LAUNCH_TUNING_MODES = new Set<string>(["quick", "thorough"]);

function hasControlChars(token: string): boolean {
  return CONTROL_CHAR_RE.test(token);
}

function isBlockedLoaderKey(key: string): boolean {
  const upper = key.toUpperCase();
  return BLOCKED_LOADER_ENV_KEYS.has(upper) || upper.startsWith("DYLD_");
}

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).length;
}

function looksLikeLocalPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "<model>" || trimmed === "<config>") return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("~/") || trimmed.startsWith("\\\\")) {
    return true;
  }
  if (trimmed.length >= 3 && trimmed[1] === ":" && (trimmed[2] === "\\" || trimmed[2] === "/")) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (MODEL_FILE_EXTS.some((ext) => lower.endsWith(ext))) return true;
  if (trimmed.includes("\\")) return true;
  const firstSlash = trimmed.indexOf("/");
  return firstSlash >= 0 && trimmed.indexOf("/", firstSlash + 1) >= 0;
}

export function isSecretLaunchKey(key: string): boolean {
  const upper = key.toUpperCase();
  return SECRET_KEY_SUBSTRINGS.some((needle) => upper.includes(needle));
}

export function isCredentialToken(token: string): boolean {
  const trimmed = token.trim();
  const lower = trimmed.toLowerCase();
  const eqIdx = lower.indexOf("=");
  const key = eqIdx >= 0 ? lower.slice(0, eqIdx) : lower;
  const val = eqIdx >= 0 ? lower.slice(eqIdx + 1) : "";
  if (FORBIDDEN_CREDENTIAL_FLAGS.has(key) || key.startsWith("sk-") || val.startsWith("sk-")) {
    return true;
  }
  const candidates = eqIdx >= 0 ? [trimmed.slice(eqIdx + 1), trimmed] : [trimmed];
  for (const cand of candidates) {
    if (!cand.includes("://")) continue;
    try {
      const parsed = new URL(cand);
      if (parsed.username || parsed.password) return true;
    } catch {
      return true;
    }
  }
  return false;
}

function normalizeTokenList(
  raw: unknown,
  maxItems: number,
  forbidPortCtxFlags: boolean,
): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: string[] = [];
  for (let i = 0; i < raw.length && out.length < maxItems; i++) {
    const item = raw[i];
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > MAX_LAUNCH_TOKEN_LEN || hasControlChars(trimmed)) continue;
    const eqIdx = trimmed.indexOf("=");
    const flag = (eqIdx >= 0 ? trimmed.slice(0, eqIdx) : trimmed).toLowerCase();
    const skipFollowingValue = () => {
      if (eqIdx < 0 && i + 1 < raw.length && typeof raw[i + 1] === "string") {
        const next = raw[i + 1].trim();
        if (next && !next.startsWith("-")) i++;
      }
    };
    if (isCredentialToken(trimmed)) {
      if (FORBIDDEN_CREDENTIAL_FLAGS.has(flag)) skipFollowingValue();
      continue;
    }
    if (forbidPortCtxFlags && FORBIDDEN_STARTUP_FLAGS.has(flag)) {
      skipFollowingValue();
      continue;
    }
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
}

function normalizeOptionalInt(raw: unknown, min: number, max: number): number | undefined {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
    return undefined;
  }
  return raw;
}

function sanitizeLaunchEnv(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const parsed: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (parsed.length >= MAX_LAUNCH_ENV_ENTRIES) break;
    if (!LAUNCH_ENV_KEY_RE.test(key) || isBlockedLoaderKey(key) || isSecretLaunchKey(key)) {
      continue;
    }
    if (typeof value !== "string" || hasControlChars(value)) continue;
    const trimmed = value.trim();
    if (
      !trimmed ||
      utf8ByteLength(trimmed) > MAX_LAUNCH_ENV_VAL_LEN ||
      looksLikeLocalPath(trimmed) ||
      isCredentialToken(trimmed)
    ) {
      continue;
    }
    parsed.push([key, trimmed]);
  }
  return parsed.length > 0 ? Object.fromEntries(parsed) : undefined;
}

function sanitizeLaunchRequestParams(
  raw: unknown,
): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const parsed: Array<[string, string | number | boolean]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (parsed.length >= MAX_LAUNCH_REQUEST_PARAMS) break;
    if (!LAUNCH_REQ_PARAM_KEY_RE.test(key) || isBlockedLoaderKey(key) || isSecretLaunchKey(key)) {
      continue;
    }
    if (typeof value === "string") {
      if (hasControlChars(value)) continue;
      const trimmed = value.trim();
      if (
        !trimmed ||
        utf8ByteLength(trimmed) > MAX_LAUNCH_REQ_PARAM_VAL_LEN ||
        looksLikeLocalPath(trimmed) ||
        isCredentialToken(trimmed)
      ) {
        continue;
      }
      parsed.push([key, trimmed]);
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) continue;
      parsed.push([key, Object.is(value, -0) ? 0 : value]);
    } else if (typeof value === "boolean") {
      parsed.push([key, value]);
    }
  }
  return parsed.length > 0 ? Object.fromEntries(parsed) : undefined;
}

function sanitizeLaunchTuning(raw: unknown): LaunchTuningRecord | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.source !== "string" || !LAUNCH_TUNING_SOURCES.has(rec.source)) return undefined;
  const out: LaunchTuningRecord = { source: rec.source as LaunchTuningSource };
  if (typeof rec.answer_class === "string" && LAUNCH_TUNING_ANSWER_CLASSES.has(rec.answer_class)) {
    out.answer_class = rec.answer_class as LaunchTuningAnswerClass;
  }
  if (typeof rec.mode === "string" && LAUNCH_TUNING_MODES.has(rec.mode)) {
    out.mode = rec.mode as LaunchTuningMode;
  }
  if (
    typeof rec.gain_pct === "number" &&
    Number.isFinite(rec.gain_pct) &&
    rec.gain_pct >= -100 &&
    rec.gain_pct <= 10000
  ) {
    out.gain_pct = Object.is(rec.gain_pct, -0) ? 0 : rec.gain_pct;
  }
  return out;
}

function assembleLaunchConfig(fields: {
  command?: string[];
  startupArgs?: string[];
  contextSize?: number;
  gpuLayers?: number;
  threads?: number;
  formal?: boolean;
  env?: Record<string, string>;
  requestParams?: Record<string, string | number | boolean>;
  tuning?: LaunchTuningRecord;
}): LaunchConfigRecord | null {
  const { command, startupArgs, contextSize, gpuLayers, threads, formal, env, requestParams, tuning } =
    fields;
  if (
    !command &&
    !startupArgs &&
    contextSize === undefined &&
    gpuLayers === undefined &&
    threads === undefined &&
    formal === undefined &&
    !env &&
    !requestParams &&
    !tuning
  ) {
    return null;
  }
  const out: LaunchConfigRecord = {};
  if (command) out.command = command;
  if (startupArgs) out.startup_args = startupArgs;
  if (contextSize !== undefined) out.context_size = contextSize;
  if (gpuLayers !== undefined) out.gpu_layers = gpuLayers;
  if (threads !== undefined) out.threads = threads;
  if (formal !== undefined) out.formal = formal;
  if (env) out.env = env;
  if (requestParams) out.request_params = requestParams;
  if (tuning) out.tuning = tuning;
  return out;
}

export function parseLaunchConfig(raw: unknown): LaunchConfigRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  return assembleLaunchConfig({
    command: normalizeTokenList(obj.command, MAX_LAUNCH_COMMAND_TOKENS, false),
    startupArgs: normalizeTokenList(obj.startup_args, MAX_LAUNCH_STARTUP_ARGS, true),
    contextSize: normalizeOptionalInt(obj.context_size, 1, 10_000_000),
    gpuLayers: normalizeOptionalInt(obj.gpu_layers, -1, 9999),
    threads: normalizeOptionalInt(obj.threads, 1, 4096),
    formal: typeof obj.formal === "boolean" ? obj.formal : undefined,
    env: sanitizeLaunchEnv(obj.env),
    requestParams: sanitizeLaunchRequestParams(obj.request_params),
    tuning: sanitizeLaunchTuning(obj.tuning),
  });
}

function parseStrictTokenArray(
  raw: unknown,
  maxItems: number,
  forbidPortCtxFlags: boolean,
): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > maxItems) throw new Error("invalid_launch_config");
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") throw new Error("invalid_launch_config");
    const trimmed = item.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > MAX_LAUNCH_TOKEN_LEN ||
      hasControlChars(trimmed)
    ) {
      throw new Error("invalid_launch_config");
    }
    if (isCredentialToken(trimmed)) throw new Error("launch_config_credentials_forbidden");
    if (forbidPortCtxFlags) {
      const eqIdx = trimmed.indexOf("=");
      const flag = (eqIdx >= 0 ? trimmed.slice(0, eqIdx) : trimmed).toLowerCase();
      if (FORBIDDEN_STARTUP_FLAGS.has(flag)) throw new Error("invalid_launch_config");
    }
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
}

function parseStrictInt(raw: unknown, min: number, max: number): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
    throw new Error("invalid_launch_config");
  }
  return raw;
}

function parseStrictEnv(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid_launch_config");
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return undefined;
  if (entries.length > MAX_LAUNCH_ENV_ENTRIES) throw new Error("invalid_launch_config");
  const parsed: Array<[string, string]> = [];
  for (const [key, value] of entries) {
    if (!LAUNCH_ENV_KEY_RE.test(key) || isBlockedLoaderKey(key)) {
      throw new Error("invalid_launch_config");
    }
    if (isSecretLaunchKey(key)) throw new Error("launch_config_credentials_forbidden");
    if (typeof value !== "string" || hasControlChars(value)) {
      throw new Error("invalid_launch_config");
    }
    const trimmed = value.trim();
    if (trimmed.length === 0 || utf8ByteLength(trimmed) > MAX_LAUNCH_ENV_VAL_LEN) {
      throw new Error("invalid_launch_config");
    }
    if (isCredentialToken(trimmed)) throw new Error("launch_config_credentials_forbidden");
    if (looksLikeLocalPath(trimmed)) throw new Error("invalid_launch_config");
    parsed.push([key, trimmed]);
  }
  return Object.fromEntries(parsed);
}

function parseStrictRequestParams(
  raw: unknown,
): Record<string, string | number | boolean> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid_launch_config");
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return undefined;
  if (entries.length > MAX_LAUNCH_REQUEST_PARAMS) throw new Error("invalid_launch_config");
  const parsed: Array<[string, string | number | boolean]> = [];
  for (const [key, value] of entries) {
    if (!LAUNCH_REQ_PARAM_KEY_RE.test(key) || isBlockedLoaderKey(key)) {
      throw new Error("invalid_launch_config");
    }
    if (isSecretLaunchKey(key)) throw new Error("launch_config_credentials_forbidden");
    if (typeof value === "string") {
      if (hasControlChars(value)) throw new Error("invalid_launch_config");
      const trimmed = value.trim();
      if (trimmed.length === 0 || utf8ByteLength(trimmed) > MAX_LAUNCH_REQ_PARAM_VAL_LEN) {
        throw new Error("invalid_launch_config");
      }
      if (isCredentialToken(trimmed)) throw new Error("launch_config_credentials_forbidden");
      if (looksLikeLocalPath(trimmed)) throw new Error("invalid_launch_config");
      parsed.push([key, trimmed]);
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("invalid_launch_config");
      parsed.push([key, Object.is(value, -0) ? 0 : value]);
    } else if (typeof value === "boolean") {
      parsed.push([key, value]);
    } else {
      throw new Error("invalid_launch_config");
    }
  }
  return Object.fromEntries(parsed);
}

function parseStrictTuning(raw: unknown): LaunchTuningRecord | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid_launch_config");
  const rec = raw as Record<string, unknown>;
  if (typeof rec.source !== "string" || !LAUNCH_TUNING_SOURCES.has(rec.source)) {
    throw new Error("invalid_launch_config");
  }
  const out: LaunchTuningRecord = { source: rec.source as LaunchTuningSource };
  if (rec.answer_class !== undefined && rec.answer_class !== null) {
    if (
      typeof rec.answer_class !== "string" ||
      !LAUNCH_TUNING_ANSWER_CLASSES.has(rec.answer_class)
    ) {
      throw new Error("invalid_launch_config");
    }
    out.answer_class = rec.answer_class as LaunchTuningAnswerClass;
  }
  if (rec.mode !== undefined && rec.mode !== null) {
    if (typeof rec.mode !== "string" || !LAUNCH_TUNING_MODES.has(rec.mode)) {
      throw new Error("invalid_launch_config");
    }
    out.mode = rec.mode as LaunchTuningMode;
  }
  if (rec.gain_pct !== undefined && rec.gain_pct !== null) {
    if (
      typeof rec.gain_pct !== "number" ||
      !Number.isFinite(rec.gain_pct) ||
      rec.gain_pct < -100 ||
      rec.gain_pct > 10000
    ) {
      throw new Error("invalid_launch_config");
    }
    out.gain_pct = Object.is(rec.gain_pct, -0) ? 0 : rec.gain_pct;
  }
  return out;
}

export function parseStrictLaunchConfig(raw: unknown): LaunchConfigRecord | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid_launch_config");
  const rec = raw as Record<string, unknown>;
  let formal: boolean | undefined;
  if (rec.formal !== undefined && rec.formal !== null) {
    if (typeof rec.formal !== "boolean") throw new Error("invalid_launch_config");
    formal = rec.formal;
  }
  return assembleLaunchConfig({
    command: parseStrictTokenArray(rec.command, MAX_LAUNCH_COMMAND_TOKENS, false),
    startupArgs: parseStrictTokenArray(rec.startup_args, MAX_LAUNCH_STARTUP_ARGS, true),
    contextSize: parseStrictInt(rec.context_size, 1, 10_000_000),
    gpuLayers: parseStrictInt(rec.gpu_layers, -1, 9999),
    threads: parseStrictInt(rec.threads, 1, 4096),
    formal,
    env: parseStrictEnv(rec.env),
    requestParams: parseStrictRequestParams(rec.request_params),
    tuning: parseStrictTuning(rec.tuning),
  });
}
