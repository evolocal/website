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

export interface LaunchTuningRecord
  extends LaunchTuningOutcome,
    LaunchTuningThroughput,
    LaunchTuningChanges {
  source: LaunchTuningSource;
}

export type LaunchTuning = LaunchTuningRecord;

export interface LaunchTuningParseDeps {
  envKeyRe: RegExp;
  reqParamKeyRe: RegExp;
  forbiddenCredentialFlags: ReadonlySet<string>;
  forbiddenStartupFlags: ReadonlySet<string>;
  safeTokenCountFlags: ReadonlySet<string>;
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
] as const satisfies readonly LaunchTuningSource[];

const LAUNCH_TUNING_ANSWER_CLASSES = [
  "exact",
  "placement",
  "nonrepeatable",
  "quality",
] as const satisfies readonly LaunchTuningAnswerClass[];

const LAUNCH_TUNING_MODES = ["quick", "thorough"] as const satisfies readonly LaunchTuningMode[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findOption<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" ? allowed.find((item) => item === value) : undefined;
}

function rejectOrSkip(
  strict: boolean,
  code: "invalid_launch_config" | "launch_config_credentials_forbidden" = "invalid_launch_config",
): void {
  if (strict) throw new Error(code);
}

function parseTuningTps(raw: unknown, strict: boolean): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > 100000) {
    rejectOrSkip(strict);
    return undefined;
  }
  return raw;
}

function parseChangedList(
  raw: unknown,
  maxItems: number,
  strict: boolean,
  checkItem: (trimmed: string) => "ok" | "invalid" | "cred",
): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || (strict && raw.length > maxItems)) {
    rejectOrSkip(strict);
    return undefined;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (!strict && out.length >= maxItems) break;
    if (typeof item !== "string") {
      rejectOrSkip(strict);
      continue;
    }
    const trimmed = item.trim();
    const verdict = checkItem(trimmed);
    if (verdict !== "ok") {
      rejectOrSkip(
        strict,
        verdict === "cred" ? "launch_config_credentials_forbidden" : "invalid_launch_config",
      );
      continue;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : undefined;
}

export function parseLaunchTuningRecord(
  raw: unknown,
  strict: boolean,
  deps: LaunchTuningParseDeps,
): LaunchTuningRecord | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) {
    rejectOrSkip(strict);
    return undefined;
  }
  const source = findOption(raw.source, LAUNCH_TUNING_SOURCES);
  if (!source) {
    rejectOrSkip(strict);
    return undefined;
  }
  const out: LaunchTuningRecord = { source };
  if (raw.answer_class !== undefined && raw.answer_class !== null) {
    const answerClass = findOption(raw.answer_class, LAUNCH_TUNING_ANSWER_CLASSES);
    if (!answerClass) {
      rejectOrSkip(strict);
    } else {
      out.answer_class = answerClass;
    }
  }
  if (raw.mode !== undefined && raw.mode !== null) {
    const mode = findOption(raw.mode, LAUNCH_TUNING_MODES);
    if (!mode) {
      rejectOrSkip(strict);
    } else {
      out.mode = mode;
    }
  }
  if (raw.gain_pct !== undefined && raw.gain_pct !== null) {
    if (
      typeof raw.gain_pct !== "number" ||
      !Number.isFinite(raw.gain_pct) ||
      raw.gain_pct < -100 ||
      raw.gain_pct > 10000
    ) {
      rejectOrSkip(strict);
    } else {
      out.gain_pct = Object.is(raw.gain_pct, -0) ? 0 : raw.gain_pct;
    }
  }
  const baseTps = parseTuningTps(raw.base_tps, strict);
  if (baseTps !== undefined) out.base_tps = baseTps;
  const tunedTps = parseTuningTps(raw.tuned_tps, strict);
  if (tunedTps !== undefined) out.tuned_tps = tunedTps;
  const changedArgs = parseChangedList(
    raw.changed_args,
    MAX_LAUNCH_CHANGED_ARGS,
    strict,
    (trimmed) => {
      if (!LAUNCH_CHANGED_ARG_RE.test(trimmed)) return "invalid";
      const lower = trimmed.toLowerCase();
      if (
        deps.forbiddenCredentialFlags.has(lower) ||
        (!deps.safeTokenCountFlags.has(lower) && deps.isSecretKey(trimmed))
      ) {
        return "cred";
      }
      if (deps.forbiddenStartupFlags.has(lower)) return "invalid";
      return "ok";
    },
  );
  if (changedArgs) out.changed_args = changedArgs;
  const changedEnv = parseChangedList(
    raw.changed_env,
    MAX_LAUNCH_CHANGED_ENV,
    strict,
    (trimmed) => {
      if (!deps.envKeyRe.test(trimmed) || deps.isBlockedLoaderKey(trimmed)) return "invalid";
      if (deps.isSecretKey(trimmed)) return "cred";
      return "ok";
    },
  );
  if (changedEnv) out.changed_env = changedEnv;
  const changedRequestParams = parseChangedList(
    raw.changed_request_params,
    MAX_LAUNCH_CHANGED_REQ_PARAMS,
    strict,
    (trimmed) => {
      if (!deps.reqParamKeyRe.test(trimmed) || deps.isBlockedLoaderKey(trimmed)) return "invalid";
      if (deps.isSecretKey(trimmed)) return "cred";
      return "ok";
    },
  );
  if (changedRequestParams) out.changed_request_params = changedRequestParams;
  return out;
}
