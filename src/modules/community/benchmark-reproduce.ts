import {
  parseLaunchConfig,
  type LaunchConfigRecord,
} from "@/modules/community/launch-config-parse";
import {
  isActiveBlockAdvisory,
  matchBlockedModelAdvisory,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
} from "@/modules/community/model-security";

const CONTROL_OR_SPACE_RE = /[\u0000-\u0020\u007f]/;
const SAFE_POSIX_TOKEN_RE = /^[A-Za-z0-9_./:=+-]+$/;

export function quotePosixArg(token: string): string {
  if (
    token === "<model>" ||
    token === "<config>" ||
    token === "<mmproj>" ||
    SAFE_POSIX_TOKEN_RE.test(token)
  ) {
    return token;
  }
  return `'${token.replace(/'/g, "'\"'\"'")}'`;
}

interface BenchmarkPublisherContext {
  modelSourceRef?: string | null;
  modelPublisher?: string | null;
  artifactPublisher?: string | null;
}

interface BenchmarkSourceIdentity {
  platform?: string;
  repo: string;
}

interface BenchmarkSourceLocation {
  url?: string;
  revision?: string;
  path?: string;
}

type BenchmarkSourceLink = BenchmarkSourceIdentity & BenchmarkSourceLocation;

interface BenchmarkSecurityGuards {
  sources?: ReadonlyArray<BenchmarkSourceLink> | null;
  securityAdvisory?: SecurityAdvisory | null;
  securityPolicy?: ModelSecurityPolicy | null;
}

type BenchmarkSecurityContext = BenchmarkPublisherContext & BenchmarkSecurityGuards;

interface BenchmarkTargetIdentity {
  artifactId: string;
  modelTitle?: string | null;
  engine?: string | null;
  suite?: string | null;
}

interface BenchmarkExecutionOptions {
  reasoningMode?: "off" | "on" | null;
  contextSize?: number | null;
}

interface BenchmarkLaunchOverride {
  memoryOverride?: boolean | null;
  launchConfig?: LaunchConfigRecord | null;
}

export type InferYardBenchmarkDeepLinkInput = BenchmarkTargetIdentity &
  BenchmarkExecutionOptions &
  BenchmarkLaunchOverride &
  BenchmarkSecurityContext;

interface BenchmarkReproduceTarget {
  artifactId?: string | null;
  modelTitle?: string | null;
  sourceUrl?: string | null;
}

interface BenchmarkReproduceVariant {
  quantization?: string | null;
  variant?: string | null;
}

interface BenchmarkReproduceFlags {
  suite?: string | null;
  engine?: string | null;
  contextSize?: number | null;
}

export type BenchmarkReproduceCommandInput = BenchmarkReproduceTarget &
  BenchmarkReproduceVariant &
  BenchmarkReproduceFlags &
  BenchmarkSecurityContext;

function isSecurityBlocked(
  artifactId: string,
  modelTitle: string | null | undefined,
  sec: BenchmarkSecurityContext,
): boolean {
  if (isActiveBlockAdvisory(sec.securityAdvisory)) return true;
  if (!sec.securityPolicy) return false;
  return Boolean(
    matchBlockedModelAdvisory(sec.securityPolicy, {
      artifactId,
      modelSourceRef: sec.modelSourceRef,
      modelPublisher: sec.modelPublisher,
      artifactPublisher: sec.artifactPublisher,
      modelName: modelTitle,
      sources: sec.sources,
    }),
  );
}

function normalizeKnownEngine(raw: string | null | undefined): string {
  const normalized = raw?.trim().toLowerCase() ?? "";
  if (!normalized || normalized === "unknown" || CONTROL_OR_SPACE_RE.test(normalized)) {
    return "";
  }
  return normalized;
}

function parseSafeHttpsUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_OR_SPACE_RE.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function buildInferYardBenchmarkDeepLink(
  input: InferYardBenchmarkDeepLinkInput,
): string | null {
  const artifactId = input.artifactId.trim();
  if (!artifactId) return null;
  if (isSecurityBlocked(artifactId, input.modelTitle, input)) return null;

  const params = new URLSearchParams();
  params.set("artifact_id", artifactId);

  const title = input.modelTitle?.trim();
  if (title) {
    params.set("title", title);
  }

  const engine = normalizeKnownEngine(input.engine);
  if (engine) {
    params.set("engine", engine);
  }

  const suite = input.suite?.trim().toLowerCase();
  if (suite) {
    params.set("suite", suite);
  }

  if (input.reasoningMode === "on" || input.reasoningMode === "off") {
    params.set("reasoning_mode", input.reasoningMode);
  }

  const cfg = input.launchConfig ? parseLaunchConfig(input.launchConfig) : null;
  const ctx = cfg?.context_size ?? input.contextSize ?? null;
  if (ctx !== null && Number.isInteger(ctx) && ctx > 0) {
    params.set("context_size", String(ctx));
  }

  if (input.memoryOverride === true || cfg?.memory_override === true) {
    params.set("memory_override", "1");
  }

  return `inferyard://benchmark?${params.toString()}`;
}

const MULTI_VARIANT_ENGINES = new Set([
  "llama-cpp",
  "splash",
  "strata",
  "polystrata",
  "ninfer",
]);

function normalizeVariantToken(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || CONTROL_OR_SPACE_RE.test(trimmed)) return "";
  return trimmed;
}

function isDirectModelFileUrl(rawUrl: string): boolean {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    return pathname.endsWith(".gguf") || pathname.endsWith(".ninfer");
  } catch {
    return false;
  }
}

function isMultiVariantRepoUrl(rawUrl: string, engine: string): boolean {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    if (pathname.includes("gguf") || pathname.includes("ninfer")) return true;
    return MULTI_VARIANT_ENGINES.has(engine) && !pathname.includes("mlx");
  } catch {
    return false;
  }
}

export function formatBenchmarkReproduceCommand(
  input: BenchmarkReproduceCommandInput,
): string | null {
  const artifactId = input.artifactId?.trim() ?? "";
  if (isSecurityBlocked(artifactId, input.modelTitle, input)) return null;

  const suite = input.suite?.trim().toLowerCase() ?? "";
  if (!suite || CONTROL_OR_SPACE_RE.test(suite)) return null;

  let resolvedUrl = parseSafeHttpsUrl(input.sourceUrl);
  let resolvedPath = "";
  if (!resolvedUrl && input.sources) {
    for (const src of input.sources) {
      const candidate = parseSafeHttpsUrl(src.url);
      if (candidate) {
        resolvedUrl = candidate;
        resolvedPath = normalizeVariantToken(src.path);
        break;
      }
    }
  }
  if (!resolvedUrl) return null;

  const engine = normalizeKnownEngine(input.engine);
  const directFile = isDirectModelFileUrl(resolvedUrl);
  const explicitVariant = normalizeVariantToken(input.variant);
  const fallbackQuant =
    !directFile && isMultiVariantRepoUrl(resolvedUrl, engine)
      ? normalizeVariantToken(input.quantization)
      : "";
  const variant = explicitVariant || (!directFile ? resolvedPath : "") || fallbackQuant;

  const tokens = ["inferyard", "eval", resolvedUrl];
  if (variant) {
    tokens.push("--variant", variant);
  }
  tokens.push("--suite", suite);
  if (engine) {
    tokens.push("--engine", engine);
  }
  const ctx = input.contextSize ?? null;
  if (ctx !== null && Number.isInteger(ctx) && ctx > 0) {
    tokens.push("--context", String(ctx));
  }

  return tokens.map(quotePosixArg).join(" ");
}
