import {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  parseLaunchTuning,
  type LaunchTuning,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningSource,
} from "./launch-tuning.ts";

export {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  type LaunchTuning,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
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
  context_size?: number;
  gpu_layers?: number;
  threads?: number;
}

interface LaunchConfigFlagSpec {
  formal?: boolean;
  memory_override?: boolean;
}

interface LaunchConfigEnvironmentSpec {
  env?: Record<string, string>;
  request_params?: Record<string, string | number | boolean>;
}

export interface LaunchConfig
  extends LaunchConfigProcessSpec,
    LaunchConfigResourceSpec,
    LaunchConfigFlagSpec,
    LaunchConfigEnvironmentSpec {
  tuning?: LaunchTuning;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isBlockedLoaderKey(key: string): boolean {
  const upper = key.toUpperCase();
  return BLOCKED_LOADER_ENV_KEYS.has(upper) || upper.startsWith("DYLD_");
}

function isSecretLaunchKey(key: string): boolean {
  const upper = key.toUpperCase().replace(/TOKENIZER/g, "");
  return SECRET_KEY_SUBSTRINGS.some((needle) => upper.includes(needle));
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

function isCredentialFlag(flagLower: string): boolean {
  if (FORBIDDEN_CREDENTIAL_FLAGS.has(flagLower)) return true;
  return (
    flagLower.startsWith("-") &&
    !SAFE_TOKEN_COUNT_FLAGS.has(flagLower) &&
    isSecretLaunchKey(flagLower)
  );
}

function isCredentialToken(token: string): boolean {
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

function parseLaunchTokenArray(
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
      CONTROL_CHAR_RE.test(trimmed)
    ) {
      throw new Error("invalid_launch_config");
    }
    if (isCredentialToken(trimmed)) {
      throw new Error("launch_config_credentials_forbidden");
    }
    if (hasLocalPathToken(trimmed)) {
      throw new Error("invalid_launch_config");
    }
    if (forbidPortCtxFlags) {
      const eqIdx = trimmed.indexOf("=");
      const flag = (eqIdx >= 0 ? trimmed.slice(0, eqIdx) : trimmed).toLowerCase();
      if (FORBIDDEN_STARTUP_FLAGS.has(flag)) throw new Error("invalid_launch_config");
    }
    out.push(trimmed);
  }
  return out.length > 0 ? out : undefined;
}

function parseLaunchEnv(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error("invalid_launch_config");
  const entries = Object.entries(raw);
  if (entries.length === 0) return undefined;
  if (entries.length > MAX_LAUNCH_ENV_ENTRIES) throw new Error("invalid_launch_config");

  const parsed: Array<[string, string]> = [];
  for (const [key, value] of entries) {
    if (!LAUNCH_ENV_KEY_RE.test(key) || isBlockedLoaderKey(key)) {
      throw new Error("invalid_launch_config");
    }
    if (isSecretLaunchKey(key)) throw new Error("launch_config_credentials_forbidden");
    if (typeof value !== "string" || CONTROL_CHAR_RE.test(value)) {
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

function parseLaunchRequestParams(
  raw: unknown,
): Record<string, string | number | boolean> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error("invalid_launch_config");
  const entries = Object.entries(raw);
  if (entries.length === 0) return undefined;
  if (entries.length > MAX_LAUNCH_REQUEST_PARAMS) throw new Error("invalid_launch_config");

  const parsed: Array<[string, string | number | boolean]> = [];
  for (const [key, value] of entries) {
    if (!LAUNCH_REQ_PARAM_KEY_RE.test(key) || isBlockedLoaderKey(key)) {
      throw new Error("invalid_launch_config");
    }
    if (isSecretLaunchKey(key)) throw new Error("launch_config_credentials_forbidden");
    if (typeof value === "string") {
      if (CONTROL_CHAR_RE.test(value)) throw new Error("invalid_launch_config");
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

const TUNING_PARSE_DEPS = {
  envKeyRe: LAUNCH_ENV_KEY_RE,
  reqParamKeyRe: LAUNCH_REQ_PARAM_KEY_RE,
  forbiddenCredentialFlags: FORBIDDEN_CREDENTIAL_FLAGS,
  forbiddenStartupFlags: FORBIDDEN_STARTUP_FLAGS,
  safeTokenCountFlags: SAFE_TOKEN_COUNT_FLAGS,
  isSecretKey: isSecretLaunchKey,
  isBlockedLoaderKey,
};

export function parseLaunchConfig(obj: Record<string, unknown>): LaunchConfig | null {
  const raw = obj.launch_config;
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) throw new Error("invalid_launch_config");
  const rec = raw;
  const command = parseLaunchTokenArray(rec.command, MAX_LAUNCH_COMMAND_TOKENS, false);
  const startupArgs = parseLaunchTokenArray(rec.startup_args, MAX_LAUNCH_STARTUP_ARGS, true);

  let contextSize: number | undefined;
  if (rec.context_size !== undefined && rec.context_size !== null) {
    if (
      typeof rec.context_size !== "number" ||
      !Number.isInteger(rec.context_size) ||
      rec.context_size < 1 ||
      rec.context_size > 10_000_000
    ) {
      throw new Error("invalid_launch_config");
    }
    contextSize = rec.context_size;
  }

  let gpuLayers: number | undefined;
  if (rec.gpu_layers !== undefined && rec.gpu_layers !== null) {
    if (
      typeof rec.gpu_layers !== "number" ||
      !Number.isInteger(rec.gpu_layers) ||
      rec.gpu_layers < -1 ||
      rec.gpu_layers > 9999
    ) {
      throw new Error("invalid_launch_config");
    }
    gpuLayers = rec.gpu_layers;
  }

  let threads: number | undefined;
  if (rec.threads !== undefined && rec.threads !== null) {
    if (
      typeof rec.threads !== "number" ||
      !Number.isInteger(rec.threads) ||
      rec.threads < 1 ||
      rec.threads > 4096
    ) {
      throw new Error("invalid_launch_config");
    }
    threads = rec.threads;
  }

  let formal: boolean | undefined;
  if (rec.formal !== undefined && rec.formal !== null) {
    if (typeof rec.formal !== "boolean") throw new Error("invalid_launch_config");
    formal = rec.formal;
  }

  let memoryOverride: boolean | undefined;
  if (rec.memory_override !== undefined && rec.memory_override !== null) {
    if (typeof rec.memory_override !== "boolean") throw new Error("invalid_launch_config");
    if (rec.memory_override) memoryOverride = true;
  }

  const env = parseLaunchEnv(rec.env);
  const requestParams = parseLaunchRequestParams(rec.request_params);
  const tuning = parseLaunchTuning(rec.tuning, TUNING_PARSE_DEPS);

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

  const out: LaunchConfig = {};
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
