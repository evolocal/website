import type { LaunchConfigRecord } from "@/modules/community/launch-config-parse";

export {
  isCredentialToken,
  isSecretLaunchKey,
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

/**
 * Declarative command preview prefixes matching `inferyard engine list --json`
 * (`DetectionSpec.CommandPreviewPrefix`).
 */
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
  vllm: {
    contextFlag: "--max-model-len",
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
    if (!match) break;
    existingKeys.add(match[1]!);
  }
  return Object.entries(env)
    .filter(([key]) => !existingKeys.has(key))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${shellQuotePosix(value)}`);
}

function hasArgFlag(args: readonly string[], flag: string): boolean {
  const lowerFlag = flag.toLowerCase();
  return args.some((token) => {
    const eqIdx = token.indexOf("=");
    const key = (eqIdx >= 0 ? token.slice(0, eqIdx) : token).toLowerCase();
    return key === lowerFlag;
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

function isNegativeNumberToken(token: string): boolean {
  return /^-\d+(?:\.\d+)?$/.test(token);
}

export function formatStartupArgChips(
  args: readonly string[] | undefined,
  maxChips = 6,
): StartupArgChipsSummary {
  if (!args || args.length === 0) {
    return { visible: [], hiddenCount: 0, hiddenSummary: "" };
  }
  const paired: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i]!;
    if (token.startsWith("-") && !token.includes("=") && i + 1 < args.length) {
      const next = args[i + 1]!;
      if (!next.startsWith("-") || isNegativeNumberToken(next)) {
        paired.push(`${token} ${next}`);
        i++;
        continue;
      }
    }
    paired.push(token);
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

export interface InferYardDeepLinkInput {
  artifactId: string;
  modelTitle?: string | null;
  engine?: string | null;
  contextSize?: number | null;
  launchConfig?: LaunchConfigRecord | null;
}

export function buildInferYardDeepLink(input: InferYardDeepLinkInput): string | null {
  const artifactId = input.artifactId.trim();
  if (!artifactId) return null;

  const params = new URLSearchParams();
  params.set("artifact_id", artifactId);
  if (input.modelTitle?.trim()) {
    params.set("title", input.modelTitle.trim());
  }
  if (input.engine?.trim()) {
    params.set("engine", input.engine.trim().toLowerCase());
  }

  const cfg = input.launchConfig;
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
      params.append("req_param", `${key}=${String(value)}`);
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
