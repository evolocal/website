export const MAX_LAUNCH_COMMAND_TOKENS = 48;
export const MAX_LAUNCH_STARTUP_ARGS = 32;
export const MAX_LAUNCH_TOKEN_LEN = 256;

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

export interface LaunchConfigRecord {
  command?: string[];
  startup_args?: string[];
  context_size?: number | null;
  gpu_layers?: number | null;
  threads?: number | null;
  formal?: boolean;
}

function hasControlChars(token: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(token);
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

export function parseLaunchConfig(raw: unknown): LaunchConfigRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const command = normalizeTokenList(obj.command, MAX_LAUNCH_COMMAND_TOKENS, false);
  const startupArgs = normalizeTokenList(obj.startup_args, MAX_LAUNCH_STARTUP_ARGS, true);
  const contextSize = normalizeOptionalInt(obj.context_size, 1, 10_000_000);
  const gpuLayers = normalizeOptionalInt(obj.gpu_layers, -1, 9999);
  const threads = normalizeOptionalInt(obj.threads, 1, 4096);
  const formal = typeof obj.formal === "boolean" ? obj.formal : undefined;

  if (
    !command &&
    !startupArgs &&
    contextSize === undefined &&
    gpuLayers === undefined &&
    threads === undefined &&
    formal === undefined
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
  return out;
}

function shellQuotePosix(token: string): string {
  if (token === "<model>" || /^[A-Za-z0-9_./:=+-]+$/.test(token)) return token;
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

export function formatLaunchCommand(
  config: LaunchConfigRecord | null | undefined,
  fallback?: { engine?: string; contextSize?: number | null },
): string | null {
  if (config?.command && config.command.length > 0) {
    return config.command.map(shellQuotePosix).join(" ");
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
    if (flags?.contextFlag && ctx && ctx > 0) {
      tokens.push(flags.contextFlag, String(ctx));
    }
    if (flags?.gpuLayersFlag && config?.gpu_layers !== undefined && config.gpu_layers !== null) {
      tokens.push(flags.gpuLayersFlag, String(config.gpu_layers));
    }
    if (flags?.threadsFlag && config?.threads !== undefined && config.threads !== null) {
      tokens.push(flags.threadsFlag, String(config.threads));
    }
  }
  tokens.push(...args);
  return tokens.length > 0 ? tokens.map(shellQuotePosix).join(" ") : null;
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

  return `inferyard://launch?${params.toString()}`;
}
