export const MAX_LAUNCH_CHANGED_ARGS = 16;
export const MAX_LAUNCH_CHANGED_ENV = 8;
export const MAX_LAUNCH_CHANGED_REQ_PARAMS = 8;

type LaunchTuningHarnessSource = "strata_auto" | "splash_auto" | "llama_cpp_auto";
type LaunchTuningRuntimeSource = "mlx_lm_auto" | "vllm_auto" | "inferyard_sweep";
type LaunchTuningManualSource = "manual";
export type LaunchTuningSource =
  | LaunchTuningHarnessSource
  | LaunchTuningRuntimeSource
  | LaunchTuningManualSource;
export type LaunchTuningAnswerClass = "exact" | "placement" | "nonrepeatable" | "quality";
export type LaunchTuningMode = "quick" | "thorough";

interface LaunchTuningOutcome {
  answer_class?: LaunchTuningAnswerClass;
  mode?: LaunchTuningMode;
  gain_pct?: number;
}

interface LaunchTuningThroughput {
  base_tps?: number;
  tuned_tps?: number;
}

interface LaunchTuningChanges {
  changed_args?: string[];
  changed_env?: string[];
  changed_request_params?: string[];
}

export interface LaunchTuning
  extends LaunchTuningOutcome,
    LaunchTuningThroughput,
    LaunchTuningChanges {
  source: LaunchTuningSource;
}

export interface LaunchTuningParseDeps {
  envKeyRe: RegExp;
  reqParamKeyRe: RegExp;
  forbiddenCredentialFlags: ReadonlySet<string>;
  forbiddenStartupFlags: ReadonlySet<string>;
  safeTokenCountFlags?: ReadonlySet<string>;
  isSecretKey: (key: string) => boolean;
  isBlockedLoaderKey: (key: string) => boolean;
}

const LAUNCH_CHANGED_ARG_RE = /^--?[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

const LAUNCH_TUNING_SOURCES = [
  "strata_auto",
  "splash_auto",
  "llama_cpp_auto",
  "mlx_lm_auto",
  "vllm_auto",
  "inferyard_sweep",
  "manual",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isLaunchTuningSource(value: unknown): value is LaunchTuningSource {
  return typeof value === "string" && LAUNCH_TUNING_SOURCES.some((src) => src === value);
}

function isLaunchTuningAnswerClass(value: unknown): value is LaunchTuningAnswerClass {
  return (
    value === "exact" ||
    value === "placement" ||
    value === "nonrepeatable" ||
    value === "quality"
  );
}

function isLaunchTuningMode(value: unknown): value is LaunchTuningMode {
  return value === "quick" || value === "thorough";
}

function parseTuningTps(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > 100000) {
    throw new Error("invalid_launch_config");
  }
  return raw;
}

function parseChangedArgs(
  raw: unknown,
  deps: LaunchTuningParseDeps,
): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > MAX_LAUNCH_CHANGED_ARGS) {
    throw new Error("invalid_launch_config");
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") throw new Error("invalid_launch_config");
    const trimmed = item.trim();
    if (!LAUNCH_CHANGED_ARG_RE.test(trimmed)) throw new Error("invalid_launch_config");
    const lower = trimmed.toLowerCase();
    if (
      deps.forbiddenCredentialFlags.has(lower) ||
      (!deps.safeTokenCountFlags?.has(lower) && deps.isSecretKey(trimmed))
    ) {
      throw new Error("launch_config_credentials_forbidden");
    }
    if (deps.forbiddenStartupFlags.has(lower)) throw new Error("invalid_launch_config");
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : undefined;
}

function parseChangedKeys(
  raw: unknown,
  maxItems: number,
  keyRe: RegExp,
  deps: LaunchTuningParseDeps,
): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > maxItems) throw new Error("invalid_launch_config");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") throw new Error("invalid_launch_config");
    const trimmed = item.trim();
    if (!keyRe.test(trimmed) || deps.isBlockedLoaderKey(trimmed)) {
      throw new Error("invalid_launch_config");
    }
    if (deps.isSecretKey(trimmed)) throw new Error("launch_config_credentials_forbidden");
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : undefined;
}

export function parseLaunchTuning(
  raw: unknown,
  deps: LaunchTuningParseDeps,
): LaunchTuning | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error("invalid_launch_config");

  if (!isLaunchTuningSource(raw.source)) {
    throw new Error("invalid_launch_config");
  }
  const out: LaunchTuning = { source: raw.source };

  if (raw.answer_class !== undefined && raw.answer_class !== null) {
    if (!isLaunchTuningAnswerClass(raw.answer_class)) {
      throw new Error("invalid_launch_config");
    }
    out.answer_class = raw.answer_class;
  }

  if (raw.mode !== undefined && raw.mode !== null) {
    if (!isLaunchTuningMode(raw.mode)) {
      throw new Error("invalid_launch_config");
    }
    out.mode = raw.mode;
  }

  if (raw.gain_pct !== undefined && raw.gain_pct !== null) {
    if (
      typeof raw.gain_pct !== "number" ||
      !Number.isFinite(raw.gain_pct) ||
      raw.gain_pct < -100 ||
      raw.gain_pct > 10000
    ) {
      throw new Error("invalid_launch_config");
    }
    out.gain_pct = Object.is(raw.gain_pct, -0) ? 0 : raw.gain_pct;
  }

  const baseTps = parseTuningTps(raw.base_tps);
  if (baseTps !== undefined) out.base_tps = baseTps;

  const tunedTps = parseTuningTps(raw.tuned_tps);
  if (tunedTps !== undefined) out.tuned_tps = tunedTps;

  const changedArgs = parseChangedArgs(raw.changed_args, deps);
  if (changedArgs) out.changed_args = changedArgs;

  const changedEnv = parseChangedKeys(
    raw.changed_env,
    MAX_LAUNCH_CHANGED_ENV,
    deps.envKeyRe,
    deps,
  );
  if (changedEnv) out.changed_env = changedEnv;

  const changedRequestParams = parseChangedKeys(
    raw.changed_request_params,
    MAX_LAUNCH_CHANGED_REQ_PARAMS,
    deps.reqParamKeyRe,
    deps,
  );
  if (changedRequestParams) out.changed_request_params = changedRequestParams;

  return out;
}
