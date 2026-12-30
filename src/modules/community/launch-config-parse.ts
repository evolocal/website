import {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  parseLaunchTuningRecord,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningRecord,
  type LaunchTuningSource,
} from "@/modules/community/launch-tuning-parse";

export {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningRecord,
  type LaunchTuningSource,
};

export const MAX_LAUNCH_COMMAND_TOKENS = 48;
export const MAX_LAUNCH_STARTUP_ARGS = 32;
export const MAX_LAUNCH_TOKEN_LEN = 256;
export const MAX_LAUNCH_ENV_ENTRIES = 8;
export const MAX_LAUNCH_ENV_VAL_LEN = 128;
export const MAX_LAUNCH_REQUEST_PARAMS = 8;
export const MAX_LAUNCH_REQ_PARAM_VAL_LEN = 64;

interface LaunchConfigProcessSpec {
  command?: string[];
  startup_args?: string[];
}

interface LaunchConfigResourceSpec {
  context_size?: number | null;
  gpu_layers?: number | null;
  threads?: number | null;
}

interface LaunchConfigFlagSpec {
  formal?: boolean;
  memory_override?: boolean;
}

interface LaunchConfigEnvironmentSpec {
  env?: Record<string, string>;
  request_params?: Record<string, string | number | boolean>;
}

export interface LaunchConfigRecord
  extends LaunchConfigProcessSpec,
    LaunchConfigResourceSpec,
    LaunchConfigFlagSpec,
    LaunchConfigEnvironmentSpec {
  tuning?: LaunchTuningRecord;
}

const FORBIDDEN_CREDENTIAL_FLAGS = new Set([
  "--api-key", "--api_key", "--api-key-file", "-k", "--password",
  "--token", "--auth-token", "--bearer-token", "-hft", "--hf-token",
]);

const FORBIDDEN_STARTUP_FLAGS = new Set([
  "--port", "-p", "--host", "-h", "-c", "--ctx-size",
  "--context-length", "--max-model-len", "--max-context", "--max-ctx",
]);

const SAFE_TOKEN_COUNT_FLAGS = new Set([
  "--max-tokens", "--max_tokens", "--max-num-batched-tokens", "--max_num_batched_tokens",
  "--max-output-tokens", "--max-completion-tokens", "--draft-tokens", "--spec-draft-tokens",
  "--num-speculative-tokens", "--max-tokens-per-request",
]);

const CREDENTIAL_VALUE_PREFIXES = ["sk-", "ghp_", "github_pat_", "hf_"] as const;
const BEARER_TOKEN_RE = /\bbearer\s+\S/i;
const JWT_TOKEN_RE = /^eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]{3,}$/;

const SECRET_KEY_SUBSTRINGS = [
  "KEY", "TOKEN", "SECRET", "PASSWORD", "PASSWD",
  "AUTH", "CREDENTIAL", "COOKIE", "PRIVATE", "BEARER",
] as const;

const BLOCKED_LOADER_ENV_KEYS = new Set([
  "DYLD_INSERT_LIBRARIES", "DYLD_LIBRARY_PATH", "DYLD_FRAMEWORK_PATH",
  "LD_PRELOAD", "PYTHONINSPECT", "PYTHONSTARTUP",
]);

const MODEL_FILE_EXTS = [
  ".gguf", ".strata", ".safetensors", ".bin", ".mlx",
  ".jinja", ".jinja2", ".j2", ".ninfer",
] as const;
const UTF8_ENCODER = new TextEncoder();

const LAUNCH_ENV_KEY_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const LAUNCH_REQ_PARAM_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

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
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("~/") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("\\\\")
  ) {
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

function hasLocalPathToken(token: string): boolean {
  const trimmed = token.trim();
  if (looksLikeLocalPath(trimmed)) return true;
  const eqIdx = trimmed.indexOf("=");
  return eqIdx >= 0 && looksLikeLocalPath(trimmed.slice(eqIdx + 1));
}

export function isSecretLaunchKey(key: string): boolean {
  const upper = key.toUpperCase().replace(/TOKENIZER/g, "");
  return SECRET_KEY_SUBSTRINGS.some((needle) => upper.includes(needle));
}

function isCredentialFlag(flagLower: string): boolean {
  if (FORBIDDEN_CREDENTIAL_FLAGS.has(flagLower)) return true;
  return (
    flagLower.startsWith("-") &&
    !SAFE_TOKEN_COUNT_FLAGS.has(flagLower) &&
    isSecretLaunchKey(flagLower)
  );
}

export function isCredentialToken(token: string): boolean {
  const trimmed = token.trim();
  const lower = trimmed.toLowerCase();
  const eqIdx = trimmed.indexOf("=");
  const key = eqIdx >= 0 ? lower.slice(0, eqIdx) : lower;
  if (isCredentialFlag(key)) return true;
  const candidates = eqIdx >= 0 ? [trimmed.slice(eqIdx + 1).trim(), trimmed] : [trimmed];
  for (const cand of candidates) {
    if (!cand) continue;
    const candLower = cand.toLowerCase();
    if (
      CREDENTIAL_VALUE_PREFIXES.some((prefix) => candLower.startsWith(prefix)) ||
      BEARER_TOKEN_RE.test(cand) ||
      JWT_TOKEN_RE.test(cand)
    ) {
      return true;
    }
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

const TUNING_PARSE_DEPS = {
  envKeyRe: LAUNCH_ENV_KEY_RE,
  reqParamKeyRe: LAUNCH_REQ_PARAM_KEY_RE,
  forbiddenCredentialFlags: FORBIDDEN_CREDENTIAL_FLAGS,
  forbiddenStartupFlags: FORBIDDEN_STARTUP_FLAGS,
  safeTokenCountFlags: SAFE_TOKEN_COUNT_FLAGS,
  isSecretKey: isSecretLaunchKey,
  isBlockedLoaderKey,
};

function rejectOrSkip(
  strict: boolean,
  code: "invalid_launch_config" | "launch_config_credentials_forbidden" = "invalid_launch_config",
): void {
  if (strict) throw new Error(code);
}

function parseSafeStringVal(raw: unknown, maxBytes: number, strict: boolean): string | null {
  if (typeof raw !== "string" || hasControlChars(raw)) {
    rejectOrSkip(strict);
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || utf8ByteLength(trimmed) > maxBytes) {
    rejectOrSkip(strict);
    return null;
  }
  if (isCredentialToken(trimmed)) {
    rejectOrSkip(strict, "launch_config_credentials_forbidden");
    return null;
  }
  if (looksLikeLocalPath(trimmed)) {
    rejectOrSkip(strict);
    return null;
  }
  return trimmed;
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
      if (eqIdx < 0 && isCredentialFlag(flag) && i + 1 < raw.length) {
        i++;
      }
      continue;
    }
    if (hasLocalPathToken(trimmed)) continue;
    if (forbidPortCtxFlags && FORBIDDEN_STARTUP_FLAGS.has(flag)) {
      skipFollowingValue();
      continue;
    }
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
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
    if (hasLocalPathToken(trimmed)) throw new Error("invalid_launch_config");
    if (forbidPortCtxFlags) {
      const eqIdx = trimmed.indexOf("=");
      const flag = (eqIdx >= 0 ? trimmed.slice(0, eqIdx) : trimmed).toLowerCase();
      if (FORBIDDEN_STARTUP_FLAGS.has(flag)) throw new Error("invalid_launch_config");
    }
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
}

function parseIntField(raw: unknown, min: number, max: number, strict: boolean): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
    rejectOrSkip(strict);
    return undefined;
  }
  return raw;
}

function parseEnvMap(raw: unknown, strict: boolean): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    rejectOrSkip(strict);
    return undefined;
  }
  const entries: Array<[string, unknown]> = Object.entries(raw);
  if (entries.length === 0) return undefined;
  if (strict && entries.length > MAX_LAUNCH_ENV_ENTRIES) throw new Error("invalid_launch_config");

  const parsed: Array<[string, string]> = [];
  for (const [key, value] of entries) {
    if (!strict && parsed.length >= MAX_LAUNCH_ENV_ENTRIES) break;
    if (!LAUNCH_ENV_KEY_RE.test(key) || isBlockedLoaderKey(key)) {
      rejectOrSkip(strict);
      continue;
    }
    if (isSecretLaunchKey(key)) {
      rejectOrSkip(strict, "launch_config_credentials_forbidden");
      continue;
    }
    const clean = parseSafeStringVal(value, MAX_LAUNCH_ENV_VAL_LEN, strict);
    if (clean !== null) parsed.push([key, clean]);
  }
  return parsed.length > 0 ? Object.fromEntries(parsed) : undefined;
}

function parseRequestParamMap(
  raw: unknown,
  strict: boolean,
): Record<string, string | number | boolean> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    rejectOrSkip(strict);
    return undefined;
  }
  const entries: Array<[string, unknown]> = Object.entries(raw);
  if (entries.length === 0) return undefined;
  if (strict && entries.length > MAX_LAUNCH_REQUEST_PARAMS) {
    throw new Error("invalid_launch_config");
  }

  const parsed: Array<[string, string | number | boolean]> = [];
  for (const [key, value] of entries) {
    if (!strict && parsed.length >= MAX_LAUNCH_REQUEST_PARAMS) break;
    if (!LAUNCH_REQ_PARAM_KEY_RE.test(key) || isBlockedLoaderKey(key)) {
      rejectOrSkip(strict);
      continue;
    }
    if (isSecretLaunchKey(key)) {
      rejectOrSkip(strict, "launch_config_credentials_forbidden");
      continue;
    }
    if (typeof value === "string") {
      const clean = parseSafeStringVal(value, MAX_LAUNCH_REQ_PARAM_VAL_LEN, strict);
      if (clean !== null) parsed.push([key, clean]);
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        rejectOrSkip(strict);
        continue;
      }
      parsed.push([key, Object.is(value, -0) ? 0 : value]);
    } else if (typeof value === "boolean") {
      parsed.push([key, value]);
    } else {
      rejectOrSkip(strict);
    }
  }
  return parsed.length > 0 ? Object.fromEntries(parsed) : undefined;
}

interface AssembleLaunchConfigProcessFields {
  command?: string[];
  startupArgs?: string[];
}

interface AssembleLaunchConfigResourceFields {
  contextSize?: number;
  gpuLayers?: number;
  threads?: number;
}

interface AssembleLaunchConfigFlagFields {
  formal?: boolean;
  memoryOverride?: boolean;
}

interface AssembleLaunchConfigEnvironmentFields {
  env?: Record<string, string>;
  requestParams?: Record<string, string | number | boolean>;
}

interface AssembleLaunchConfigFields
  extends AssembleLaunchConfigProcessFields,
    AssembleLaunchConfigResourceFields,
    AssembleLaunchConfigFlagFields,
    AssembleLaunchConfigEnvironmentFields {
  tuning?: LaunchTuningRecord;
}

function assembleLaunchConfig(fields: AssembleLaunchConfigFields): LaunchConfigRecord | null {
  const { command, startupArgs, contextSize, gpuLayers, threads, formal, memoryOverride, env, requestParams, tuning } =
    fields;
  if (
    !command &&
    !startupArgs &&
    contextSize === undefined &&
    gpuLayers === undefined &&
    threads === undefined &&
    formal === undefined &&
    memoryOverride === undefined &&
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
  if (memoryOverride !== undefined) out.memory_override = memoryOverride;
  if (env) out.env = env;
  if (requestParams) out.request_params = requestParams;
  if (tuning) out.tuning = tuning;
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStrictBool(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "boolean") throw new Error("invalid_launch_config");
  return raw;
}

export function parseLaunchConfig(raw: unknown): LaunchConfigRecord | null {
  if (!isRecord(raw)) return null;
  return assembleLaunchConfig({
    command: normalizeTokenList(raw.command, MAX_LAUNCH_COMMAND_TOKENS, false),
    startupArgs: normalizeTokenList(raw.startup_args, MAX_LAUNCH_STARTUP_ARGS, true),
    contextSize: parseIntField(raw.context_size, 1, 10_000_000, false),
    gpuLayers: parseIntField(raw.gpu_layers, -1, 9999, false),
    threads: parseIntField(raw.threads, 1, 4096, false),
    formal: typeof raw.formal === "boolean" ? raw.formal : undefined,
    memoryOverride: raw.memory_override === true ? true : undefined,
    env: parseEnvMap(raw.env, false),
    requestParams: parseRequestParamMap(raw.request_params, false),
    tuning: parseLaunchTuningRecord(raw.tuning, false, TUNING_PARSE_DEPS),
  });
}

export function parseStrictLaunchConfig(raw: unknown): LaunchConfigRecord | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) throw new Error("invalid_launch_config");
  const formal = parseStrictBool(raw.formal);
  const memoryOverride = parseStrictBool(raw.memory_override) ? true : undefined;
  return assembleLaunchConfig({
    command: parseStrictTokenArray(raw.command, MAX_LAUNCH_COMMAND_TOKENS, false),
    startupArgs: parseStrictTokenArray(raw.startup_args, MAX_LAUNCH_STARTUP_ARGS, true),
    contextSize: parseIntField(raw.context_size, 1, 10_000_000, true),
    gpuLayers: parseIntField(raw.gpu_layers, -1, 9999, true),
    threads: parseIntField(raw.threads, 1, 4096, true),
    formal,
    memoryOverride,
    env: parseEnvMap(raw.env, true),
    requestParams: parseRequestParamMap(raw.request_params, true),
    tuning: parseLaunchTuningRecord(raw.tuning, true, TUNING_PARSE_DEPS),
  });
}
