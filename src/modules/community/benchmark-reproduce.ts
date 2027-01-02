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

interface BenchmarkSecurityGuards {
  sources?: ReadonlyArray<{ platform?: string; repo: string; url?: string; revision?: string }> | null;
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

interface BenchmarkReproduceFlags {
  suite?: string | null;
  engine?: string | null;
  contextSize?: number | null;
}

export type BenchmarkReproduceCommandInput = BenchmarkReproduceTarget &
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

export function formatBenchmarkReproduceCommand(
  input: BenchmarkReproduceCommandInput,
): string | null {
  const artifactId = input.artifactId?.trim() ?? "";
  if (isSecurityBlocked(artifactId, input.modelTitle, input)) return null;

  const suite = input.suite?.trim().toLowerCase() ?? "";
  if (!suite || CONTROL_OR_SPACE_RE.test(suite)) return null;

  let resolvedUrl = parseSafeHttpsUrl(input.sourceUrl);
  if (!resolvedUrl && input.sources) {
    for (const src of input.sources) {
      const candidate = parseSafeHttpsUrl(src.url);
      if (candidate) {
        resolvedUrl = candidate;
        break;
      }
    }
  }
  if (!resolvedUrl) return null;

  const tokens = ["inferyard", "eval", resolvedUrl, "--suite", suite];
  const engine = normalizeKnownEngine(input.engine);
  if (engine) {
    tokens.push("--engine", engine);
  }
  const ctx = input.contextSize ?? null;
  if (ctx !== null && Number.isInteger(ctx) && ctx > 0) {
    tokens.push("--context", String(ctx));
  }

  return tokens.map(quotePosixArg).join(" ");
}
