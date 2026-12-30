import { createLogger, redactString, type Logger } from "../_shared/logger.ts";

export const DEFAULT_CATALOG_BUNDLE_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
export const SECURITY_POLICY_CACHE_TTL_MS = 5 * 60 * 1000;
export const SECURITY_POLICY_STALE_TTL_MS = 60 * 60 * 1000;
export const SECURITY_POLICY_TIMEOUT_MS = 2500;

export type EdgeSecurityAdvisoryStatus = "active" | "revoked" | "superseded";
export type EdgeSecurityAdvisoryAction = "block" | "warn";
type EdgeSecurityLocationScope = "repo" | "revision" | "publisher";
type EdgeSecurityHashScope = "sha256" | "template_sha256";
export type EdgeSecurityAdvisoryScope = EdgeSecurityLocationScope | EdgeSecurityHashScope;

export interface EdgeSecurityAdvisorySourceMatch {
  repos?: string[];
  publishers?: string[];
}

export interface EdgeSecurityAdvisoryMatch extends EdgeSecurityAdvisorySourceMatch {
  file_sha256?: string[];
  template_sha256?: string[];
}

export interface EdgeSecurityAdvisoryReferences {
  evidence_urls?: string[];
  reference_url?: string;
}

export interface EdgeSecurityAdvisory extends EdgeSecurityAdvisoryReferences {
  id: string;
  status: EdgeSecurityAdvisoryStatus;
  severity: string;
  action: EdgeSecurityAdvisoryAction;
  scope?: EdgeSecurityAdvisoryScope;
  revision?: string;
  reason_code: string;
  summary: string;
  match: EdgeSecurityAdvisoryMatch;
}

export interface EdgeModelSecurityPolicy {
  schema_version: number;
  definition?: string;
  policy_version: string;
  updated_at?: string;
  advisories: EdgeSecurityAdvisory[];
}

export interface EdgeSecurityBundleSnapshot {
  policy: EdgeModelSecurityPolicy | null;
  blockedArtifactIds: Map<string, EdgeSecurityAdvisory>;
}

export interface EdgeSubmissionSecurityTarget {
  artifact_id: string;
  model_source_ref: string;
  model_title: string;
  model_publisher: string;
  source_manifest_sha256: string;
}

const defaultLogger = createLogger("edge:inferyard-submit");
const SHA256_RE = /^[0-9a-f]{64}$/i;
const REV_RE = /^[0-9a-f]{40}$/i;
const REPO_SEG_RE = /^[A-Za-z0-9._-]+$/;
const HF_HOSTS = new Set(["huggingface.co", "www.huggingface.co", "hf.co", "www.hf.co", "hf-mirror.com", "www.hf-mirror.com"]);
const MS_HOSTS = new Set(["modelscope.cn", "www.modelscope.cn"]);

const policyCache = new Map<
  string,
  { snapshot: EdgeSecurityBundleSnapshot; freshUntil: number; staleUntil: number }
>();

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

export function resetSecurityPolicyCacheForTests(): void {
  policyCache.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAdvisoryStatus(value: unknown): value is EdgeSecurityAdvisoryStatus {
  return value === "active" || value === "revoked" || value === "superseded";
}

function isAdvisoryAction(value: unknown): value is EdgeSecurityAdvisoryAction {
  return value === "block" || value === "warn";
}

function isAdvisoryScope(value: unknown): value is EdgeSecurityAdvisoryScope {
  return (
    value === "repo" ||
    value === "revision" ||
    value === "publisher" ||
    value === "sha256" ||
    value === "template_sha256"
  );
}

const asObj = (v: unknown): Record<string, unknown> | null => (isRecord(v) ? v : null);
const asStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function safeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return redactString(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return redactString(rawUrl.split(/[?#]/, 1)[0] ?? "");
  }
}

function safeExternalUrl(raw: unknown): string | undefined {
  const text = asStr(raw);
  if (!text) return undefined;
  try {
    const parsed = new URL(text);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function normalizeSha256(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^sha256:/i, "");
  return SHA256_RE.test(cleaned) ? cleaned.toLowerCase() : null;
}

function extractRevFromRef(raw: string | null | undefined): string | null {
  const text = asStr(raw);
  if (!text) return null;
  const atMatch = /@([0-9a-f]{40})(?:[/?#]|$)/i.exec(text);
  if (atMatch?.[1]) return atMatch[1].toLowerCase();
  const pathMatch = /\/(?:resolve|blob|commit|tree)\/([0-9a-f]{40})(?:[/?#]|$)/i.exec(text);
  return pathMatch?.[1] ? pathMatch[1].toLowerCase() : null;
}

function formatRepoPair(ownerRaw: string, repoRaw: string): string | null {
  const owner = ownerRaw.trim();
  const baseRepo = (repoRaw.trim().split(/[:@]/, 1)[0] ?? "").trim();
  const repo = baseRepo.toLowerCase().endsWith(".git") ? baseRepo.slice(0, -4) : baseRepo;
  if (!owner || !repo || owner === "." || owner === ".." || repo === "." || repo === "..") return null;
  return REPO_SEG_RE.test(owner) && REPO_SEG_RE.test(repo) ? `${owner.toLowerCase()}/${repo.toLowerCase()}` : null;
}

function formatSegmentPair(segs: readonly string[], startIndex: number): string | null {
  const owner = segs[startIndex];
  const repo = segs[startIndex + 1];
  return owner !== undefined && repo !== undefined ? formatRepoPair(owner, repo) : null;
}

export function normalizeEdgeRepoRef(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/^ollama:/i, "").trim();
  if (!text) return null;
  if (text.toLowerCase().startsWith("models--")) {
    const parts = text.slice(8).split("--");
    return parts.length === 2 ? formatSegmentPair(parts, 0) : null;
  }
  const clean = text.split(/[?#]/, 1)[0] ?? "";
  const lower = clean.toLowerCase();
  if (lower.startsWith("hf://") || lower.startsWith("modelscope://")) {
    const segs = clean.slice(clean.indexOf("://") + 3).split("/").filter(Boolean);
    if (lower.startsWith("modelscope://") && segs[0]?.toLowerCase() === "models") segs.shift();
    return formatSegmentPair(segs, 0);
  }
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const parsed = new URL(text);
      const host = parsed.hostname.toLowerCase();
      const segs = parsed.pathname.split("/").filter(Boolean);
      if (HF_HOSTS.has(host)) return formatSegmentPair(segs, 0);
      if (MS_HOSTS.has(host)) {
        if (segs[0]?.toLowerCase() === "models") segs.shift();
        return formatSegmentPair(segs, 0);
      }
      return null;
    } catch {
      return null;
    }
  }
  const segs = clean.split("/").filter(Boolean);
  if (segs.length >= 3) {
    const firstSegment = segs[0];
    if (firstSegment === undefined) return null;
    const first = firstSegment.toLowerCase();
    if (HF_HOSTS.has(first)) return formatSegmentPair(segs, 1);
    if (MS_HOSTS.has(first)) {
      const off = segs[1]?.toLowerCase() === "models" ? 2 : 1;
      return formatSegmentPair(segs, off);
    }
    return null;
  }
  return segs.length === 2 && !clean.includes("://") ? formatSegmentPair(segs, 0) : null;
}

export function hasSecurityOverride(raw: unknown, depth = 0): boolean {
  if (depth > 5 || raw === null || raw === undefined || typeof raw !== "object") return false;
  if (Array.isArray(raw)) return raw.some((item) => hasSecurityOverride(item, depth + 1));
  if (!isRecord(raw)) return false;
  if (raw.security_override === true) return true;
  const nested = asObj(raw.security);
  if (nested && (nested.override === true || nested.security_override === true)) return true;
  return Object.values(raw).some((v) => Boolean(v && typeof v === "object" && hasSecurityOverride(v, depth + 1)));
}

function collectMany(fn: (v: string) => string | null, ...sources: unknown[]): string[] {
  const out: string[] = [];
  for (const src of sources) {
    for (const item of Array.isArray(src) ? src : [src]) {
      if (typeof item !== "string") continue;
      const norm = fn(item);
      if (norm) out.push(norm);
    }
  }
  return [...new Set(out)];
}

function parseAdvisory(rawItem: unknown, index: number, log: Logger): EdgeSecurityAdvisory | null {
  const e = asObj(rawItem);
  if (!e) {
    log.warn("inferyard_submit_security_advisory_malformed", { index, reason: "not_an_object" });
    return null;
  }
  const id = asStr(e.id);
  const rawStatus = asStr(e.status);
  const status = isAdvisoryStatus(rawStatus) ? rawStatus : null;
  const rawAction = asStr(e.action) ?? asStr(e.severity);
  const action = isAdvisoryAction(rawAction) ? rawAction : null;
  const severity = asStr(e.severity) ?? action;
  const rawScope = asStr(e.scope);
  const scope = isAdvisoryScope(rawScope) ? rawScope : undefined;
  const summary = asStr(e.summary);
  const reasonCode = asStr(e.reason_code) ?? asStr(e.vector) ?? "security_advisory";
  const evidenceUrls = collectMany((u) => safeExternalUrl(u) ?? null, e.evidence_urls);
  const referenceUrl = safeExternalUrl(e.reference_url) ?? evidenceUrls[0];
  const rawMatch = asObj(e.match);
  const repos = collectMany(normalizeEdgeRepoRef, rawMatch?.repos, e.repo);
  const publishers = collectMany((v) => asStr(v)?.toLowerCase() ?? null, rawMatch?.publishers, e.publisher);
  const fileSha = collectMany(normalizeSha256, rawMatch?.file_sha256, e.file_sha256, e.sha256);
  const tmplSha = collectMany(normalizeSha256, rawMatch?.template_sha256, e.template_sha256);
  const rawRev = asStr(e.revision);
  const revision = rawRev && REV_RE.test(rawRev) ? rawRev.toLowerCase() : undefined;
  if (!id || !status || !action || !severity || !summary || (scope === "revision" && (!revision || repos.length === 0)) || repos.length + publishers.length + fileSha.length + tmplSha.length === 0) {
    log.warn("inferyard_submit_security_advisory_malformed", { index, advisory_id: id ?? undefined, reason: "invalid_fields" });
    return null;
  }
  return {
    id, status, severity, action, reason_code: reasonCode, summary,
    ...(scope ? { scope } : {}), ...(revision ? { revision } : {}),
    ...(evidenceUrls.length ? { evidence_urls: evidenceUrls } : {}), ...(referenceUrl ? { reference_url: referenceUrl } : {}),
    match: {
      ...(repos.length ? { repos } : {}), ...(publishers.length ? { publishers } : {}),
      ...(fileSha.length ? { file_sha256: fileSha } : {}), ...(tmplSha.length ? { template_sha256: tmplSha } : {}),
    },
  };
}

function matchPolicyTarget(
  policy: EdgeModelSecurityPolicy | null,
  reposInput: readonly (string | null | undefined)[],
  publishersInput: readonly (string | null | undefined)[],
  hashesInput: readonly (string | null | undefined)[],
): EdgeSecurityAdvisory | null {
  if (!policy || policy.advisories.length === 0) return null;
  const repoSet = new Set<string>();
  const publisherSet = new Set<string>();
  const explicitPublishers = new Set<string>();
  const singleSegments = new Set<string>();
  const revSet = new Set<string>();
  const hashSet = new Set<string>();
  for (const val of reposInput) {
    const rev = extractRevFromRef(val);
    if (rev) revSet.add(rev);
    const trimmed = asStr(val);
    if (trimmed && !trimmed.includes("/") && !trimmed.includes("\\")) singleSegments.add(trimmed);
    const norm = normalizeEdgeRepoRef(val);
    if (!norm) continue;
    repoSet.add(norm);
    const slashIdx = norm.indexOf("/");
    if (slashIdx > 0) publisherSet.add(norm.slice(0, slashIdx));
  }
  for (const val of publishersInput) {
    const c = asStr(val);
    if (!c) continue;
    const low = c.toLowerCase();
    publisherSet.add(low);
    explicitPublishers.add(low);
  }
  for (const pub of explicitPublishers) {
    for (const seg of singleSegments) {
      const combined = normalizeEdgeRepoRef(`${pub}/${seg}`);
      if (combined) repoSet.add(combined);
    }
  }
  for (const val of hashesInput) { const n = normalizeSha256(val); if (n) hashSet.add(n); }
  if (repoSet.size + publisherSet.size + hashSet.size === 0) return null;

  for (const adv of policy.advisories) {
    if (adv.status !== "active" || (adv.action !== "block" && adv.severity !== "block")) continue;
    const repoMatched = Boolean(adv.match.repos?.some((r) => repoSet.has(normalizeEdgeRepoRef(r) ?? r.toLowerCase())));
    if (adv.scope === "revision" && adv.revision) {
      if (repoMatched && revSet.has(adv.revision.toLowerCase())) return adv;
      continue;
    }
    if (repoMatched) return adv;
    if (adv.match.publishers?.some((p) => publisherSet.has(p.trim().toLowerCase()))) return adv;
    if (adv.match.file_sha256?.some((h) => { const n = normalizeSha256(h); return n !== null && hashSet.has(n); })) return adv;
  }
  return null;
}

function indexBlockedCatalogArtifacts(catalogRaw: unknown, policy: EdgeModelSecurityPolicy | null): Map<string, EdgeSecurityAdvisory> {
  const blocked = new Map<string, EdgeSecurityAdvisory>();
  const catalog = asObj(catalogRaw);
  if (!policy || !catalog || !Array.isArray(catalog.models)) return blocked;
  for (const rawModel of catalog.models) {
    const model = asObj(rawModel);
    if (!model || !Array.isArray(model.artifacts)) continue;
    for (const rawArt of model.artifacts) {
      const art = asObj(rawArt);
      const artifactId = asStr(art?.id);
      if (!art || !artifactId) continue;
      const sources = asObj(art.sources);
      const polyGguf = asObj(asObj(sources?.polystrata)?.gguf_sources);
      const advisory = matchPolicyTarget(
        policy,
        [artifactId, asStr(model.title), asStr(asObj(sources?.hf)?.repo), asStr(asObj(sources?.modelscope)?.repo), asStr(polyGguf?.huggingface_repo), asStr(polyGguf?.modelscope_repo)],
        [asStr(model.publisher), asStr(art.publisher)],
        [],
      );
      if (advisory) blocked.set(artifactId.toLowerCase(), advisory);
    }
  }
  return blocked;
}

export function parseEdgeSecurityBundle(
  raw: unknown,
  log: Logger = defaultLogger,
): EdgeSecurityBundleSnapshot & { malformed?: boolean } {
  const doc = asObj(raw);
  if (!doc || !isRecord(doc.catalog)) {
    log.warn("inferyard_submit_security_policy_malformed", { reason: "invalid_bundle_root" });
    return { policy: null, blockedArtifactIds: new Map(), malformed: true };
  }
  if (doc.security === undefined || doc.security === null) {
    return { policy: null, blockedArtifactIds: new Map() };
  }
  const sec = asObj(doc.security);
  const definition = asStr(sec?.definition) ?? undefined;
  const policyVersion = asStr(sec?.policy_version) ?? definition;
  if (!sec || typeof sec.schema_version !== "number" || !Number.isInteger(sec.schema_version) || sec.schema_version < 1 || !policyVersion || !Array.isArray(sec.advisories)) {
    log.warn("inferyard_submit_security_policy_malformed", { reason: !sec ? "not_an_object" : "invalid_header_or_advisories" });
    return { policy: null, blockedArtifactIds: new Map(), malformed: true };
  }
  const advisories = sec.advisories
    .map((item, idx) => parseAdvisory(item, idx, log))
    .filter((item): item is EdgeSecurityAdvisory => item !== null);
  const updatedAt = asStr(sec.updated_at);
  const policy: EdgeModelSecurityPolicy = {
    schema_version: sec.schema_version, ...(definition ? { definition } : {}), policy_version: policyVersion,
    ...(updatedAt ? { updated_at: updatedAt } : {}), advisories,
  };
  return { policy, blockedArtifactIds: indexBlockedCatalogArtifacts(doc.catalog, policy) };
}

function classifyFetchError(err: unknown): { reason: string; error_name: string } {
  const name = err instanceof Error && err.name ? err.name : "unknown";
  if (name === "AbortError" || name === "TimeoutError") return { reason: "timeout", error_name: name };
  return { reason: "network_error", error_name: name };
}

function readDenoEnvVar(key: string): string | undefined {
  const denoGlobal = Reflect.get(globalThis, "Deno");
  if (!isRecord(denoGlobal)) return undefined;
  const envObj = denoGlobal.env;
  if (!isRecord(envObj) || typeof envObj.get !== "function") return undefined;
  const val: unknown = Reflect.apply(envObj.get, envObj, [key]);
  return typeof val === "string" ? val : undefined;
}

function resolveCatalogBundleUrl(explicitUrl?: string): string | null {
  const raw =
    explicitUrl !== undefined
      ? explicitUrl
      : (readDenoEnvVar("INFERYARD_CATALOG_BUNDLE_URL") ?? DEFAULT_CATALOG_BUNDLE_URL);
  const trimmed = raw.trim();
  return !trimmed || trimmed.toLowerCase() === "off" || trimmed.toLowerCase() === "disabled" ? null : trimmed;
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? SECURITY_POLICY_TIMEOUT_MS);
  try {
    const res = await fetchFn(bundleUrl, {
      headers: { Accept: "application/json", "User-Agent": "InferYard-Submit-Guard/1" },
      signal: controller.signal,
    });
    if (!res.ok) {
      log.warn("inferyard_submit_security_policy_fetch_failed", { url: logUrl, status: res.status, elapsed_ms: Math.max(0, nowFn() - now) });
      return staleFallback("fetch_failed");
    }
    const body: unknown = await res.json();
    const parsed = parseEdgeSecurityBundle(body, log);
    if (parsed.malformed) {
      return staleFallback("malformed");
    }
    const storedAt = nowFn();
    policyCache.set(bundleUrl, {
      snapshot: parsed,
      freshUntil: storedAt + SECURITY_POLICY_CACHE_TTL_MS,
      staleUntil: storedAt + SECURITY_POLICY_STALE_TTL_MS,
    });
    return { ok: true, snapshot: parsed, source: "fetched" };
  } catch (err) {
    log.warn("inferyard_submit_security_policy_fetch_failed", { url: logUrl, elapsed_ms: Math.max(0, nowFn() - now), ...classifyFetchError(err) });
    return staleFallback("fetch_failed");
  } finally {
    clearTimeout(timer);
  }
}

export function matchBlockedSubmission(
  snapshot: EdgeSecurityBundleSnapshot | null,
  submission: EdgeSubmissionSecurityTarget,
): EdgeSecurityAdvisory | null {
  if (!snapshot) return null;
  const byArtifact = snapshot.blockedArtifactIds.get(submission.artifact_id.trim().toLowerCase());
  if (byArtifact) return byArtifact;
  return matchPolicyTarget(
    snapshot.policy,
    [submission.model_source_ref, submission.artifact_id, submission.model_title],
    [submission.model_publisher],
    [submission.source_manifest_sha256],
  );
}
