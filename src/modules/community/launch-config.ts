import {
  parseLaunchConfig,
  type LaunchConfigRecord,
  type LaunchTuningRecord,
} from "@/modules/community/launch-config-parse";
import {
  isActiveBlockAdvisory,
  matchBlockedModelAdvisory,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
} from "@/modules/community/model-security";

export {
  isCredentialToken,
  isSecretLaunchKey,
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  MAX_LAUNCH_COMMAND_TOKENS,
  MAX_LAUNCH_ENV_ENTRIES,
  MAX_LAUNCH_ENV_VAL_LEN,
  MAX_LAUNCH_REQ_PARAM_VAL_LEN,
  MAX_LAUNCH_REQUEST_PARAMS,
  MAX_LAUNCH_STARTUP_ARGS,
  MAX_LAUNCH_TOKEN_LEN,
  parseLaunchConfig,
  parseStrictLaunchConfig,
  type LaunchConfigRecord,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningRecord,
  type LaunchTuningSource,
} from "@/modules/community/launch-config-parse";

function shellQuotePosix(token: string): string {
  if (token === "<model>" || token === "<config>" || /^[A-Za-z0-9_./:=+-]+$/.test(token)) {
    return token;
  }
  return `'${token.replace(/'/g, "'\"'\"'")}'`;
}

export const ENGINE_COMMAND_PREFIXES: Readonly<Record<string, readonly string[]>> = {
  "llama-cpp": ["llama-server", "-m", "<model>"],
  "mlx-lm": ["python", "-m", "mlx_lm.server", "--model", "<model>"],
  omlx: ["omlx", "serve", "--model-dir", "<model>"],
  vllm: ["vllm", "serve", "<model>"],
  strata: ["python", "serve/server.py", "--engine", "strata", "--config", "<config>"],
  polystrata: ["python", "serve/server.py", "--engine", "strata", "--config", "<config>"],
  ninfer: ["ninfer-serve", "<model>"],
  splash: ["splash", "serve", "--model", "<model>"],
};

const ENGINE_ALIASES: Readonly<Record<string, string>> = {
  "llama.cpp": "llama-cpp",
  llama_cpp: "llama-cpp",
  llama: "llama-cpp",
  llamacpp: "llama-cpp",
  llama_server_v1: "llama-cpp",
  mlx_lm: "mlx-lm",
  mlx: "mlx-lm",
  "vllm-metal": "vllm",
  "polystrata-server": "polystrata",
  "strata-poly": "polystrata",
  "splash-cli": "splash",
  "incoai-splash": "splash",
};

interface EngineCommandFlagSpec {
  readonly contextFlag?: string;
  readonly gpuLayersFlag?: string;
  readonly threadsFlag?: string;
}

const ENGINE_COMMAND_FLAGS: Readonly<Record<string, EngineCommandFlagSpec>> = {
  "llama-cpp": {
    contextFlag: "--ctx-size",
    gpuLayersFlag: "--n-gpu-layers",
    threadsFlag: "--threads",
  },
  "mlx-lm": {
    contextFlag: "--max-model-len",
  },
  vllm: {
    contextFlag: "--max-model-len",
  },
  strata: {
    contextFlag: "--max-context",
  },
  polystrata: {
    contextFlag: "--max-context",
  },
  ninfer: {
    contextFlag: "--max-context",
  },
  splash: {
    contextFlag: "--max-context",
  },
};

export function resolveEngineCommandPrefix(engine: string): {
  canonicalId: string;
  prefix: readonly string[];
} | null {
  const normalized = engine.trim().toLowerCase();
  if (!normalized) return null;
  const canonicalId = Object.hasOwn(ENGINE_ALIASES, normalized)
    ? ENGINE_ALIASES[normalized]
    : Object.hasOwn(ENGINE_COMMAND_PREFIXES, normalized)
      ? normalized
      : normalized.includes("llama")
        ? "llama-cpp"
        : normalized;
  const prefix = Object.hasOwn(ENGINE_COMMAND_PREFIXES, canonicalId)
    ? ENGINE_COMMAND_PREFIXES[canonicalId]
    : [canonicalId, "<model>"];
  return { canonicalId, prefix };
}

function formatEnvPrefix(
  env: Record<string, string> | undefined,
  existingTokens: readonly string[],
): string[] {
  if (!env) return [];
  const existingKeys = new Set<string>();
  for (const token of existingTokens) {
    const match = /^([A-Z][A-Z0-9_]*)=/.exec(token);
    const key = match?.[1];
    if (!key) break;
    existingKeys.add(key);
  }
  return Object.entries(env)
    .filter(([key]) => !existingKeys.has(key))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${shellQuotePosix(value)}`);
}

const FLAG_CANONICAL_ALIASES: Readonly<Record<string, string>> = {
  "-fa": "--flash-attn",
  "-b": "--batch-size",
  "-ub": "--ubatch-size",
  "-ngl": "--n-gpu-layers",
  "--gpu-layers": "--n-gpu-layers",
  "-t": "--threads",
  "-tb": "--threads-batch",
  "-ctk": "--cache-type-k",
  "-ctv": "--cache-type-v",
  "-c": "--ctx-size",
  "--context-length": "--ctx-size",
  "--max-ctx": "--max-context",
};

const CORE_PARAM_FLAGS: Readonly<Record<"gpu_layers" | "threads", readonly string[]>> = {
  gpu_layers: ["--n-gpu-layers", "--gpu-layers", "-ngl"],
  threads: ["--threads", "-t"],
};

function canonicalizeFlagName(flag: string): string {
  const trimmed = flag.trim();
  const normalized = trimmed.startsWith("--") ? trimmed.toLowerCase() : trimmed;
  if (!Object.hasOwn(FLAG_CANONICAL_ALIASES, normalized)) return normalized;
  return FLAG_CANONICAL_ALIASES[normalized] ?? normalized;
}

function hasArgFlag(args: readonly string[], flag: string): boolean {
  const target = canonicalizeFlagName(flag);
  return args.some((token) => {
    const eqIdx = token.indexOf("=");
    const key = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
    return canonicalizeFlagName(key) === target;
  });
}

export function formatLaunchCommand(
  config: LaunchConfigRecord | null | undefined,
  fallback?: { engine?: string; contextSize?: number | null },
): string | null {
  if (config?.command && config.command.length > 0) {
    const envPrefix = formatEnvPrefix(config.env, config.command);
    const cmdText = config.command.map(shellQuotePosix).join(" ");
    return envPrefix.length > 0 ? `${envPrefix.join(" ")} ${cmdText}` : cmdText;
  }
  const engine = fallback?.engine?.trim().toLowerCase() ?? "";
  const args = config?.startup_args ?? [];
  const ctx = config?.context_size ?? fallback?.contextSize ?? null;
  if (!engine && args.length === 0) return null;

  const tokens: string[] = [];
  const resolved = resolveEngineCommandPrefix(engine);
  if (resolved) {
    tokens.push(...resolved.prefix);
    const flags = Object.hasOwn(ENGINE_COMMAND_FLAGS, resolved.canonicalId)
      ? ENGINE_COMMAND_FLAGS[resolved.canonicalId]
      : undefined;
    if (flags?.contextFlag && ctx && ctx > 0 && !hasArgFlag(args, flags.contextFlag)) {
      tokens.push(flags.contextFlag, String(ctx));
    }
    if (
      flags?.gpuLayersFlag &&
      config?.gpu_layers !== undefined &&
      config.gpu_layers !== null &&
      !hasArgFlag(args, flags.gpuLayersFlag)
    ) {
      tokens.push(flags.gpuLayersFlag, String(config.gpu_layers));
    }
    if (
      flags?.threadsFlag &&
      config?.threads !== undefined &&
      config.threads !== null &&
      !hasArgFlag(args, flags.threadsFlag)
    ) {
      tokens.push(flags.threadsFlag, String(config.threads));
    }
  }
  tokens.push(...args);
  if (tokens.length === 0) return null;
  const envPrefix = formatEnvPrefix(config?.env, tokens);
  const cmdText = tokens.map(shellQuotePosix).join(" ");
  return envPrefix.length > 0 ? `${envPrefix.join(" ")} ${cmdText}` : cmdText;
}

export interface StartupArgChipsSummary {
  visible: string[];
  hiddenCount: number;
  hiddenSummary: string;
}

export interface StartupArgChipItem {
  text: string;
  changed: boolean;
}

export interface StartupArgDiffChipsSummary {
  visible: StartupArgChipItem[];
  hiddenCount: number;
  hiddenSummary: string;
  changedCount: number;
}

export function extractStartupArgFlag(chip: string): string | null {
  const trimmed = chip.trim();
  if (!trimmed.startsWith("-")) return null;
  const spaceIdx = trimmed.indexOf(" ");
  const firstToken = spaceIdx >= 0 ? trimmed.slice(0, spaceIdx) : trimmed;
  const eqIdx = firstToken.indexOf("=");
  const flag = eqIdx >= 0 ? firstToken.slice(0, eqIdx) : firstToken;
  return flag.startsWith("-") && flag.length > 1 ? flag : null;
}

export function isStartupArgChipChanged(
  chip: string,
  changedArgs: readonly string[] | undefined,
): boolean {
  if (!changedArgs || changedArgs.length === 0) return false;
  const flag = extractStartupArgFlag(chip);
  if (!flag) return false;
  const target = canonicalizeFlagName(flag);
  return changedArgs.some((changed) => canonicalizeFlagName(changed) === target);
}

export function isCoreParamChanged(
  param: "gpu_layers" | "threads",
  changedArgs: readonly string[] | undefined,
): boolean {
  if (!changedArgs || changedArgs.length === 0) return false;
  const targets = new Set(CORE_PARAM_FLAGS[param].map(canonicalizeFlagName));
  return changedArgs.some((changed) => targets.has(canonicalizeFlagName(changed)));
}

export function countTuningChanges(tuning: LaunchTuningRecord | undefined): number {
  if (!tuning) return 0;
  return (
    (tuning.changed_args?.length ?? 0) +
    (tuning.changed_env?.length ?? 0) +
    (tuning.changed_request_params?.length ?? 0)
  );
}

function isNegativeNumberToken(token: string): boolean {
  return /^-\d+(?:\.\d+)?$/.test(token);
}

function pairStartupArgs(args: readonly string[] | undefined): string[] {
  if (!args || args.length === 0) return [];
  const paired: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === undefined) continue;
    const next = args[i + 1];
    if (token.startsWith("-") && !token.includes("=") && next !== undefined) {
      if (!next.startsWith("-") || isNegativeNumberToken(next)) {
        paired.push(`${token} ${next}`);
        i++;
        continue;
      }
    }
    paired.push(token);
  }
  return paired;
}

export function formatStartupArgChips(
  args: readonly string[] | undefined,
  maxChips = 6,
): StartupArgChipsSummary {
  const paired = pairStartupArgs(args);
  if (paired.length === 0) {
    return { visible: [], hiddenCount: 0, hiddenSummary: "" };
  }
  const cap = Math.max(0, Math.floor(maxChips));
  const visible = paired.slice(0, cap);
  const hidden = paired.slice(cap);
  return {
    visible,
    hiddenCount: hidden.length,
    hiddenSummary: hidden.join(" · "),
  };
}

export function formatStartupArgChipsWithDiff(
  args: readonly string[] | undefined,
  changedArgs: readonly string[] | undefined,
  maxChips = 6,
): StartupArgDiffChipsSummary {
  const paired = pairStartupArgs(args);
  if (paired.length === 0) {
    return { visible: [], hiddenCount: 0, hiddenSummary: "", changedCount: 0 };
  }
  const changed: StartupArgChipItem[] = [];
  const unchanged: StartupArgChipItem[] = [];
  for (const text of paired) {
    if (isStartupArgChipChanged(text, changedArgs)) {
      changed.push({ text, changed: true });
    } else {
      unchanged.push({ text, changed: false });
    }
  }
  const ordered = [...changed, ...unchanged];
  const cap = Math.max(0, Math.floor(maxChips));
  const visible = ordered.slice(0, cap);
  const hidden = ordered.slice(cap);
  return {
    visible,
    hiddenCount: hidden.length,
    hiddenSummary: hidden.map((item) => item.text).join(" · "),
    changedCount: changed.length,
  };
}

interface InferYardDeepLinkModelIdentity {
  modelTitle?: string | null;
  engine?: string | null;
  contextSize?: number | null;
}

interface InferYardDeepLinkLaunch {
  launchConfig?: LaunchConfigRecord | null;
  sources?: ReadonlyArray<{ platform?: string; repo: string; url?: string; revision?: string }> | null;
}

interface InferYardDeepLinkPublishers {
  modelSourceRef?: string | null;
  modelPublisher?: string | null;
  artifactPublisher?: string | null;
}

interface InferYardDeepLinkSecurity {
  securityAdvisory?: SecurityAdvisory | null;
  securityPolicy?: ModelSecurityPolicy | null;
}

export interface InferYardDeepLinkInput
  extends InferYardDeepLinkModelIdentity,
    InferYardDeepLinkLaunch,
    InferYardDeepLinkPublishers,
    InferYardDeepLinkSecurity {
  artifactId: string;
}

const DEEPLINK_INT_RE = /^[+-]?\d+$/;
const DEEPLINK_FLOAT_RE = /^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$|^[+-]?\d+[eE][+-]?\d+$/;

function formatDeepLinkScalar(value: string | number | boolean): string {
  if (typeof value === "string") {
    if (
      value === "true" ||
      value === "false" ||
      value.startsWith("str:") ||
      DEEPLINK_INT_RE.test(value) ||
      DEEPLINK_FLOAT_RE.test(value)
    ) {
      return `str:${value}`;
    }
    return value;
  }
  return String(value);
}

export function buildInferYardDeepLink(input: InferYardDeepLinkInput): string | null {
  const artifactId = input.artifactId.trim();
  if (!artifactId) return null;
  if (isActiveBlockAdvisory(input.securityAdvisory)) return null;
  if (
    matchBlockedModelAdvisory(input.securityPolicy, {
      artifactId,
      modelSourceRef: input.modelSourceRef,
      modelPublisher: input.modelPublisher,
      artifactPublisher: input.artifactPublisher,
      modelName: input.modelTitle,
      sources: input.sources,
    })
  ) {
    return null;
  }

  const params = new URLSearchParams();
  params.set("artifact_id", artifactId);
  if (input.modelTitle?.trim()) {
    params.set("title", input.modelTitle.trim());
  }
  if (input.engine?.trim()) {
    params.set("engine", input.engine.trim().toLowerCase());
  }

  const cfg = input.launchConfig ? parseLaunchConfig(input.launchConfig) : null;
  const ctx = cfg?.context_size ?? input.contextSize ?? null;
  if (ctx && Number.isInteger(ctx) && ctx > 0) {
    params.set("context_size", String(ctx));
  }
  if (cfg?.gpu_layers !== undefined && cfg.gpu_layers !== null) {
    params.set("gpu_layers", String(cfg.gpu_layers));
  }
  if (cfg?.threads !== undefined && cfg.threads !== null) {
    params.set("threads", String(cfg.threads));
  }
  if (cfg?.formal) {
    params.set("formal", "1");
  }
  if (cfg?.memory_override === true) {
    params.set("memory_override", "1");
  }
  if (cfg?.startup_args && cfg.startup_args.length > 0) {
    for (const arg of cfg.startup_args) {
      params.append("arg", arg);
    }
  }
  if (cfg?.env) {
    for (const [key, value] of Object.entries(cfg.env).sort(([a], [b]) => a.localeCompare(b))) {
      params.append("env", `${key}=${value}`);
    }
  }
  if (cfg?.request_params) {
    for (const [key, value] of Object.entries(cfg.request_params).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      params.append("req_param", `${key}=${formatDeepLinkScalar(value)}`);
    }
  }
  if (cfg?.tuning) {
    params.set("tune_source", cfg.tuning.source);
    if (cfg.tuning.answer_class) {
      params.set("tune_class", cfg.tuning.answer_class);
    }
    if (cfg.tuning.mode) {
      params.set("tune_mode", cfg.tuning.mode);
    }
  }

  return `inferyard://launch?${params.toString()}`;
}
