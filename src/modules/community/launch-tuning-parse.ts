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

export interface LaunchTuningParseDeps {
  envKeyRe: RegExp;
  reqParamKeyRe: RegExp;
  forbiddenCredentialFlags: ReadonlySet<string>;
  forbiddenStartupFlags: ReadonlySet<string>;
  isSecretKey: (key: string) => boolean;
  isBlockedLoaderKey: (key: string) => boolean;
}

const LAUNCH_CHANGED_ARG_RE = /^--?[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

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
  if (typeof raw !== "object" || Array.isArray(raw)) {
    rejectOrSkip(strict);
    return undefined;
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.source !== "string" || !LAUNCH_TUNING_SOURCES.has(rec.source)) {
    rejectOrSkip(strict);
    return undefined;
  }
  const out: LaunchTuningRecord = { source: rec.source as LaunchTuningSource };
  if (rec.answer_class !== undefined && rec.answer_class !== null) {
    if (
      typeof rec.answer_class !== "string" ||
      !LAUNCH_TUNING_ANSWER_CLASSES.has(rec.answer_class)
    ) {
      rejectOrSkip(strict);
    } else {
      out.answer_class = rec.answer_class as LaunchTuningAnswerClass;
    }
  }
  if (rec.mode !== undefined && rec.mode !== null) {
    if (typeof rec.mode !== "string" || !LAUNCH_TUNING_MODES.has(rec.mode)) {
      rejectOrSkip(strict);
    } else {
      out.mode = rec.mode as LaunchTuningMode;
    }
  }
  if (rec.gain_pct !== undefined && rec.gain_pct !== null) {
    if (
      typeof rec.gain_pct !== "number" ||
      !Number.isFinite(rec.gain_pct) ||
      rec.gain_pct < -100 ||
      rec.gain_pct > 10000
    ) {
      rejectOrSkip(strict);
    } else {
      out.gain_pct = Object.is(rec.gain_pct, -0) ? 0 : rec.gain_pct;
    }
  }
  const baseTps = parseTuningTps(rec.base_tps, strict);
  if (baseTps !== undefined) out.base_tps = baseTps;
  const tunedTps = parseTuningTps(rec.tuned_tps, strict);
  if (tunedTps !== undefined) out.tuned_tps = tunedTps;
  const changedArgs = parseChangedList(
    rec.changed_args,
    MAX_LAUNCH_CHANGED_ARGS,
    strict,
    (trimmed) => {
      if (!LAUNCH_CHANGED_ARG_RE.test(trimmed)) return "invalid";
      const lower = trimmed.toLowerCase();
      if (deps.forbiddenCredentialFlags.has(lower) || deps.isSecretKey(trimmed)) return "cred";
      if (deps.forbiddenStartupFlags.has(lower)) return "invalid";
      return "ok";
    },
  );
  if (changedArgs) out.changed_args = changedArgs;
  const changedEnv = parseChangedList(
    rec.changed_env,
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
    rec.changed_request_params,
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
