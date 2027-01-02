import {
  asNonEmptyString,
  asPlainObject,
  collectMany,
  isPlainObject,
  matchBlockedModelAdvisory,
  normalizeSha256Hex,
  parseModelSecurityPolicy,
  type MalformedSecurityEvent,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
  type SecurityAdvisoryAction,
  type SecurityAdvisoryMatch,
  type SecurityAdvisoryScope,
  type SecurityAdvisoryStatus,
  type SecurityMatchTarget,
} from "../_shared/contracts/model-security.ts";
import { createLogger, redactString, type Logger } from "../_shared/logger.ts";

export {
  type ModelSecurityPolicy as EdgeModelSecurityPolicy,
  type SecurityAdvisory as EdgeSecurityAdvisory,
  type SecurityAdvisoryAction as EdgeSecurityAdvisoryAction,
  type SecurityAdvisoryMatch as EdgeSecurityAdvisoryMatch,
  type SecurityAdvisoryScope as EdgeSecurityAdvisoryScope,
  type SecurityAdvisoryStatus as EdgeSecurityAdvisoryStatus,
};

export const DEFAULT_CATALOG_BUNDLE_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
export const SECURITY_POLICY_CACHE_TTL_MS = 5 * 60 * 1000;
export const SECURITY_POLICY_STALE_TTL_MS = 60 * 60 * 1000;
export const SECURITY_POLICY_TIMEOUT_MS = 2500;

export interface EdgeSecurityBundleSnapshot {
  policy: ModelSecurityPolicy | null;
  blockedArtifactIds: Map<string, SecurityAdvisory>;
}

export type SecurityPolicyResolution =
  | {
      ok: true;
      snapshot: EdgeSecurityBundleSnapshot | null;
      source: "disabled" | "fresh_cache" | "fetched" | "stale_cache";
    }
  | {
      ok: false;
      reason: "fetch_failed" | "malformed";
    };

export interface EdgeSubmissionSecurityTarget {
  artifact_id: string;
  model_source_ref: string;
  model_title: string;
  model_publisher: string;
  file_hashes: readonly string[];
  template_hashes: readonly string[];
  revisions: readonly string[];
  platforms: readonly string[];
}

const defaultLogger = createLogger("edge:inferyard-submit");

const policyCache = new Map<
  string,
  { snapshot: EdgeSecurityBundleSnapshot; freshUntil: number; staleUntil: number }
>();

let policyCacheEpoch = 0;
const inFlightPolicyFetches = new WeakMap<
  typeof fetch,
  Map<string, Promise<SecurityPolicyResolution>>
>();

export function resetSecurityPolicyCacheForTests(): void {
  policyCache.clear();
  policyCacheEpoch += 1;
}

function safeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return redactString(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return redactString(rawUrl.split(/[?#]/, 1)[0] ?? "");
  }
}

function collectSourceFileHashes(src: Record<string, unknown> | null): string[] {
  if (!src) return [];
  const shardHashes = Array.isArray(src.shards)
    ? src.shards.map((item) => asNonEmptyString(asPlainObject(item)?.sha256))
    : [];
  return collectMany(normalizeSha256Hex, src.sha256, src.file_sha256, shardHashes);
}

function indexBlockedCatalogArtifacts(
  catalogRaw: unknown,
  policy: ModelSecurityPolicy | null,
): Map<string, SecurityAdvisory> {
  const blocked = new Map<string, SecurityAdvisory>();
  const catalog = asPlainObject(catalogRaw);
  if (!policy || !catalog || !Array.isArray(catalog.models)) return blocked;
  for (const rawModel of catalog.models) {
    const model = asPlainObject(rawModel);
    if (!model || !Array.isArray(model.artifacts)) continue;
    for (const rawArt of model.artifacts) {
      const art = asPlainObject(rawArt);
      const artifactId = asNonEmptyString(art?.id);
      if (!art || !artifactId) continue;
      const sources = asPlainObject(art.sources);
      const hf = asPlainObject(sources?.hf);
      const ms = asPlainObject(sources?.modelscope);
      const polyGguf = asPlainObject(asPlainObject(sources?.polystrata)?.gguf_sources);
      const modelPublisher = asNonEmptyString(model.publisher);
      const artifactPublisher = asNonEmptyString(art.publisher);
      const candidates: SecurityMatchTarget[] = [
        {
          artifactId,
          modelName: asNonEmptyString(model.title),
          modelPublisher,
          artifactPublisher,
          fileHashes: collectSourceFileHashes(art),
          templateHashes: [asNonEmptyString(art.template_sha256)],
        },
      ];
      if (hf) {
        candidates.push({
          repoRefs: [asNonEmptyString(hf.repo)],
          modelPublisher,
          artifactPublisher,
          revisions: [asNonEmptyString(hf.revision)],
          platforms: ["huggingface"],
          fileHashes: collectSourceFileHashes(hf),
          templateHashes: [asNonEmptyString(hf.template_sha256)],
        });
      }
      if (ms) {
        candidates.push({
          repoRefs: [asNonEmptyString(ms.repo)],
          modelPublisher,
          artifactPublisher,
          revisions: [asNonEmptyString(ms.revision)],
          platforms: ["modelscope"],
          fileHashes: collectSourceFileHashes(ms),
          templateHashes: [asNonEmptyString(ms.template_sha256)],
        });
      }
      if (polyGguf) {
        if (asNonEmptyString(polyGguf.huggingface_repo)) {
          candidates.push({
            repoRefs: [asNonEmptyString(polyGguf.huggingface_repo)],
            modelPublisher,
            artifactPublisher,
            revisions: [
              asNonEmptyString(polyGguf.huggingface_revision) ??
                asNonEmptyString(polyGguf.revision),
            ],
            platforms: ["huggingface"],
          });
        }
        if (asNonEmptyString(polyGguf.modelscope_repo)) {
          candidates.push({
            repoRefs: [asNonEmptyString(polyGguf.modelscope_repo)],
            modelPublisher,
            artifactPublisher,
            revisions: [asNonEmptyString(polyGguf.modelscope_revision)],
            platforms: ["modelscope"],
          });
        }
      }
      const advisory =
        candidates
          .map((candidate) => matchBlockedModelAdvisory(policy, candidate))
          .find((hit) => hit !== null) ?? null;
      if (advisory) blocked.set(artifactId.toLowerCase(), advisory);
    }
  }
  return blocked;
}

function logEdgeMalformedSecurity(log: Logger, event: MalformedSecurityEvent): void {
  if (event.kind === "policy") {
    log.warn("inferyard_submit_security_policy_malformed", { reason: event.reason });
    return;
  }
  log.warn("inferyard_submit_security_advisory_malformed", {
    index: event.index,
    ...(event.advisory_id !== undefined ? { advisory_id: event.advisory_id } : {}),
    reason: event.reason,
  });
}

export function parseEdgeSecurityBundle(
  raw: unknown,
  log: Logger = defaultLogger,
): EdgeSecurityBundleSnapshot & { malformed?: boolean } {
  const doc = asPlainObject(raw);
  if (!doc || !isPlainObject(doc.catalog)) {
    log.warn("inferyard_submit_security_policy_malformed", { reason: "invalid_bundle_root" });
    return { policy: null, blockedArtifactIds: new Map(), malformed: true };
  }
  if (doc.security === undefined || doc.security === null) {
    return { policy: null, blockedArtifactIds: new Map() };
  }
  const policy = parseModelSecurityPolicy(doc.security, (event) =>
    logEdgeMalformedSecurity(log, event),
  );
  if (!policy) {
    return { policy: null, blockedArtifactIds: new Map(), malformed: true };
  }
  return { policy, blockedArtifactIds: indexBlockedCatalogArtifacts(doc.catalog, policy) };
}

function classifyFetchError(err: unknown): { reason: string; error_name: string } {
  const name = err instanceof Error && err.name ? err.name : "unknown";
  if (name === "AbortError" || name === "TimeoutError") return { reason: "timeout", error_name: name };
  return { reason: "network_error", error_name: name };
}

function readDenoEnvVar(key: string): string | undefined {
  const denoGlobal = Reflect.get(globalThis, "Deno");
  if (!isPlainObject(denoGlobal)) return undefined;
  const envObj = denoGlobal.env;
  if (!isPlainObject(envObj) || typeof envObj.get !== "function") return undefined;
  const val: unknown = Reflect.apply(envObj.get, envObj, [key]);
  return typeof val === "string" ? val : undefined;
}

function resolveCatalogBundleUrl(explicitUrl?: string): string | null {
  const raw =
    explicitUrl !== undefined
      ? explicitUrl
      : (readDenoEnvVar("INFERYARD_CATALOG_BUNDLE_URL") ?? DEFAULT_CATALOG_BUNDLE_URL);
  const trimmed = raw.trim();
  return !trimmed || trimmed.toLowerCase() === "off" || trimmed.toLowerCase() === "disabled"
    ? null
    : trimmed;
}

export interface SecuritySnapshotFetchOptions {
  fetchImpl?: typeof fetch;
  catalogBundleUrl?: string;
  timeoutMs?: number;
}

export interface SecuritySnapshotOptions extends SecuritySnapshotFetchOptions {
  now?: () => number;
  logger?: Logger;
}

export async function getCachedSecuritySnapshot(
  options?: SecuritySnapshotOptions,
): Promise<SecurityPolicyResolution> {
  const bundleUrl = resolveCatalogBundleUrl(options?.catalogBundleUrl);
  if (!bundleUrl) return { ok: true, snapshot: null, source: "disabled" };
  const nowFn = options?.now ?? Date.now;
  const cached = policyCache.get(bundleUrl);
  const now = nowFn();
  if (cached && now < cached.freshUntil) {
    return { ok: true, snapshot: cached.snapshot, source: "fresh_cache" };
  }

  const log = options?.logger ?? defaultLogger;
  const fetchFn = options?.fetchImpl ?? fetch;
  const logUrl = safeUrlForLog(bundleUrl);
  const epoch = policyCacheEpoch;
  const inFlightKey = `${epoch}|${bundleUrl}`;
  let inFlightBucket = inFlightPolicyFetches.get(fetchFn);
  if (!inFlightBucket) {
    inFlightBucket = new Map<string, Promise<SecurityPolicyResolution>>();
    inFlightPolicyFetches.set(fetchFn, inFlightBucket);
  }
  const existingInFlight = inFlightBucket.get(inFlightKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const staleFallback = (reason: "fetch_failed" | "malformed"): SecurityPolicyResolution => {
    const checkNow = nowFn();
    const latest = policyCache.get(bundleUrl) ?? cached;
    if (latest && checkNow < latest.freshUntil) {
      return { ok: true, snapshot: latest.snapshot, source: "fresh_cache" };
    }
    if (latest && checkNow < latest.staleUntil) {
      log.warn("inferyard_submit_security_policy_stale_fallback", {
        url: logUrl,
        reason,
        stale_remaining_ms: latest.staleUntil - checkNow,
      });
      return { ok: true, snapshot: latest.snapshot, source: "stale_cache" };
    }
    return { ok: false, reason };
  };

  const pending = (async (): Promise<SecurityPolicyResolution> => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      options?.timeoutMs ?? SECURITY_POLICY_TIMEOUT_MS,
    );
    try {
      const res = await fetchFn(bundleUrl, {
        headers: { Accept: "application/json", "User-Agent": "InferYard-Submit-Guard/1" },
        signal: controller.signal,
      });
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        log.warn("inferyard_submit_security_policy_fetch_failed", {
          url: logUrl,
          status: res.status,
          elapsed_ms: Math.max(0, nowFn() - now),
        });
        return staleFallback("fetch_failed");
      }
      const body: unknown = await res.json();
      const parsed = parseEdgeSecurityBundle(body, log);
      if (parsed.malformed) {
        return staleFallback("malformed");
      }
      const storedAt = nowFn();
      if (epoch === policyCacheEpoch) {
        policyCache.set(bundleUrl, {
          snapshot: parsed,
          freshUntil: storedAt + SECURITY_POLICY_CACHE_TTL_MS,
          staleUntil: storedAt + SECURITY_POLICY_STALE_TTL_MS,
        });
      }
      return { ok: true, snapshot: parsed, source: "fetched" };
    } catch (err) {
      log.warn("inferyard_submit_security_policy_fetch_failed", {
        url: logUrl,
        elapsed_ms: Math.max(0, nowFn() - now),
        ...classifyFetchError(err),
      });
      return staleFallback("fetch_failed");
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    if (inFlightBucket.get(inFlightKey) === pending) {
      inFlightBucket.delete(inFlightKey);
    }
  });

  inFlightBucket.set(inFlightKey, pending);
  return pending;
}

export function matchBlockedSubmission(
  snapshot: EdgeSecurityBundleSnapshot | null,
  submission: EdgeSubmissionSecurityTarget,
): SecurityAdvisory | null {
  if (!snapshot) return null;
  const byArtifact = snapshot.blockedArtifactIds.get(submission.artifact_id.trim().toLowerCase());
  if (byArtifact) return byArtifact;
  return matchBlockedModelAdvisory(snapshot.policy, {
    artifactId: submission.artifact_id,
    modelSourceRef: submission.model_source_ref,
    modelName: submission.model_title,
    modelPublisher: submission.model_publisher,
    revisions: submission.revisions,
    platforms: submission.platforms,
    fileHashes: submission.file_hashes,
    templateHashes: submission.template_hashes,
  });
}
