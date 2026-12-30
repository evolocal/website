import { createLogger } from "@/lib/logger";
import {
  asNonEmptyString, asPlainObject, extractPlatformFromRef, extractPublisherFromRepo,
  extractRevisionFromRef, normalizeRevisionHex, normalizeSecurityRepoRef, normalizeSha256Hex,
  safeExternalAdvisoryUrl,
} from "@/modules/community/model-security-ref";

export {
  extractPublisherFromRepo, normalizeSecurityRepoRef, normalizeSha256Hex, safeExternalAdvisoryUrl,
} from "@/modules/community/model-security-ref";

export type SecurityAdvisoryStatus = "active" | "revoked" | "superseded";
export type SecurityAdvisoryAction = "block" | "warn";
type SecurityAdvisorySourceScope = "repo" | "publisher";
type SecurityAdvisoryArtifactScope = "revision" | "sha256" | "template_sha256";
export type SecurityAdvisoryScope = SecurityAdvisorySourceScope | SecurityAdvisoryArtifactScope;

interface SecurityAdvisoryRepoMatch {
  repos?: string[];
  publishers?: string[];
}

interface SecurityAdvisoryHashMatch {
  file_sha256?: string[];
  template_sha256?: string[];
}

export type SecurityAdvisoryMatch = SecurityAdvisoryRepoMatch & SecurityAdvisoryHashMatch;

interface SecurityAdvisoryScopeSpec {
  scope?: SecurityAdvisoryScope;
  platform?: string;
  repo?: string;
}

interface SecurityAdvisoryTargetSpec {
  publisher?: string;
  revision?: string;
  sha256?: string[];
}

interface SecurityAdvisoryDigestSpec {
  template_sha256?: string[];
  vector?: string;
  evidence_urls?: string[];
}

interface SecurityAdvisoryLifecycle {
  reference_url?: string;
  added_at?: string;
  revoked_reason?: string;
}

export interface SecurityAdvisory
  extends SecurityAdvisoryScopeSpec,
    SecurityAdvisoryTargetSpec,
    SecurityAdvisoryDigestSpec,
    SecurityAdvisoryLifecycle {
  id: string;
  status: SecurityAdvisoryStatus;
  severity: string;
  action: SecurityAdvisoryAction;
  reason_code: string;
  summary: string;
  match: SecurityAdvisoryMatch;
}

export interface ModelSecurityPolicy {
  schema_version: number;
  definition?: string;
  policy_version: string;
  updated_at?: string;
  advisories: SecurityAdvisory[];
}

interface SecurityMatchArtifactTarget {
  artifactId?: string | null;
  modelSourceRef?: string | null;
  modelName?: string | null;
}

interface SecurityMatchPublisherTarget {
  modelPublisher?: string | null;
  artifactPublisher?: string | null;
}

interface SecurityMatchLocationTarget {
  platform?: string | null;
  revision?: string | null;
}

interface SecurityMatchSourceItem {
  platform?: string;
  repo: string;
  url?: string;
  revision?: string;
}

interface SecurityMatchDigestTarget {
  sources?: ReadonlyArray<SecurityMatchSourceItem> | null;
  sourceManifestSha256?: string | null;
  artifactSha256?: string | null;
}

interface SecurityMatchTemplateTarget {
  templateSha256?: string | null;
}

export type SecurityMatchTarget = SecurityMatchArtifactTarget &
  SecurityMatchPublisherTarget &
  SecurityMatchLocationTarget &
  SecurityMatchDigestTarget &
  SecurityMatchTemplateTarget;

interface RowSecurityMetaIdentity {
  title?: string;
  model_publisher?: string;
  artifact_publisher?: string;
}

interface RowSecurityMetaSources {
  sources?: ReadonlyArray<SecurityMatchSourceItem>;
  securityAdvisory?: SecurityAdvisory | null;
}

export interface RowSecurityCandidate {
  artifactId: string;
  meta?: RowSecurityMetaIdentity & RowSecurityMetaSources;
  securityAdvisory?: SecurityAdvisory | null;
}

const logger = createLogger("community:model-security");
const VALID_STATUSES = [
  "active",
  "revoked",
  "superseded",
] as const satisfies readonly SecurityAdvisoryStatus[];
const VALID_ACTIONS = ["block", "warn"] as const satisfies readonly SecurityAdvisoryAction[];
const VALID_SCOPES = [
  "repo",
  "revision",
  "publisher",
  "sha256",
  "template_sha256",
] as const satisfies readonly SecurityAdvisoryScope[];

function findOption<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value !== null ? (allowed.find((item) => item === value) ?? null) : null;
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

function parseAdvisory(rawItem: unknown, index: number): SecurityAdvisory | null {
  const e = asPlainObject(rawItem);
  if (!e) { logger.warn("model_security_advisory_malformed", { index, reason: "not_an_object" }); return null; }
  const id = asNonEmptyString(e.id);
  const status = findOption(asNonEmptyString(e.status), VALID_STATUSES);
  const rawAction = asNonEmptyString(e.action) ?? asNonEmptyString(e.severity);
  const action = findOption(rawAction, VALID_ACTIONS);
  const severity = asNonEmptyString(e.severity) ?? action;
  const matchedScope = findOption(asNonEmptyString(e.scope), VALID_SCOPES);
  const scope = matchedScope !== null ? matchedScope : undefined;
  const summary = asNonEmptyString(e.summary);
  const vector = asNonEmptyString(e.vector) ?? undefined;
  const reasonCode = asNonEmptyString(e.reason_code) ?? vector ?? "security_advisory";
  const evidenceUrls = collectMany((u) => safeExternalAdvisoryUrl(u) ?? null, e.evidence_urls);
  const referenceUrl = safeExternalAdvisoryUrl(e.reference_url) ?? evidenceUrls[0];
  const rawMatch = asPlainObject(e.match);
  const repos = collectMany(normalizeSecurityRepoRef, rawMatch?.repos, e.repo);
  const publishers = collectMany((v) => asNonEmptyString(v)?.toLowerCase() ?? null, rawMatch?.publishers, e.publisher);
  const fileSha = collectMany(normalizeSha256Hex, rawMatch?.file_sha256, e.file_sha256, e.sha256);
  const tmplSha = collectMany(normalizeSha256Hex, rawMatch?.template_sha256, e.template_sha256);
  const revision = normalizeRevisionHex(asNonEmptyString(e.revision));
  const invalidRev = scope === "revision" && (!revision || repos.length === 0);
  if (!id || !status || !action || !severity || !summary || invalidRev || repos.length + publishers.length + fileSha.length + tmplSha.length === 0) {
    logger.warn("model_security_advisory_malformed", { index, advisory_id: id ?? undefined, reason: "invalid_fields" });
    return null;
  }
  const platform = asNonEmptyString(e.platform);
  const repo = asNonEmptyString(e.repo);
  const publisher = asNonEmptyString(e.publisher);
  const addedAt = asNonEmptyString(e.added_at);
  const revokedReason = asNonEmptyString(e.revoked_reason);
  return {
    id, status, severity, action, reason_code: reasonCode, summary,
    ...(scope ? { scope } : {}), ...(platform ? { platform } : {}), ...(repo ? { repo } : {}),
    ...(publisher ? { publisher } : {}), ...(revision ? { revision } : {}),
    ...(fileSha.length ? { sha256: fileSha } : {}), ...(tmplSha.length ? { template_sha256: tmplSha } : {}),
    ...(vector ? { vector } : {}), ...(evidenceUrls.length ? { evidence_urls: evidenceUrls } : {}),
    ...(referenceUrl ? { reference_url: referenceUrl } : {}), ...(addedAt ? { added_at: addedAt } : {}),
    ...(revokedReason ? { revoked_reason: revokedReason } : {}),
    match: {
      ...(repos.length ? { repos } : {}), ...(publishers.length ? { publishers } : {}),
      ...(fileSha.length ? { file_sha256: fileSha } : {}), ...(tmplSha.length ? { template_sha256: tmplSha } : {}),
    },
  };
}

export function parseModelSecurityPolicy(raw: unknown): ModelSecurityPolicy | null {
  if (raw === undefined || raw === null) return null;
  const obj = asPlainObject(raw);
  if (!obj) {
    logger.warn("model_security_policy_malformed", { reason: "not_an_object" });
    return null;
  }
  const schemaVersion = obj.schema_version;
  const definition = asNonEmptyString(obj.definition) ?? undefined;
  const policyVersion = asNonEmptyString(obj.policy_version) ?? definition;
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion) || schemaVersion < 1 || !policyVersion || !Array.isArray(obj.advisories)) {
    logger.warn("model_security_policy_malformed", { reason: "invalid_header_or_advisories" });
    return null;
  }
  const advisories = obj.advisories.map(parseAdvisory).filter((item): item is SecurityAdvisory => item !== null);
  const updatedAt = asNonEmptyString(obj.updated_at);
  return { schema_version: schemaVersion, ...(definition ? { definition } : {}), policy_version: policyVersion, ...(updatedAt ? { updated_at: updatedAt } : {}), advisories };
}

export function isActiveBlockAdvisory(advisory: SecurityAdvisory | null | undefined): advisory is SecurityAdvisory {
  return Boolean(advisory && advisory.status === "active" && (advisory.action === "block" || advisory.severity === "block"));
}

export function matchBlockedModelAdvisory(policy: ModelSecurityPolicy | null | undefined, target: SecurityMatchTarget): SecurityAdvisory | null {
  if (!policy || policy.advisories.length === 0) return null;
  const repoCandidates: Array<{ repo: string; platform: string | null; revision: string | null }> = [];
  const publisherCandidates: Array<{ publisher: string; platform: string | null }> = [];
  const targetPlatforms = new Set<string>();
  const explicitPublishers = new Set<string>();
  const singleSegments: Array<{ segment: string; platform: string | null; revision: string | null }> = [];
  const fileHashes = new Set<string>();
  const templateHashes = new Set<string>();
  const explicitPlatform = asNonEmptyString(target.platform)?.toLowerCase() ?? null;
  if (explicitPlatform) targetPlatforms.add(explicitPlatform);
  const explicitRev = normalizeRevisionHex(target.revision);

  for (const src of target.sources ?? []) {
    const platform =
      asNonEmptyString(src.platform)?.toLowerCase() ??
      extractPlatformFromRef(src.url) ??
      extractPlatformFromRef(src.repo) ??
      explicitPlatform;
    if (platform) targetPlatforms.add(platform);
    const revision =
      normalizeRevisionHex(src.revision) ??
      extractRevisionFromRef(src.url) ??
      extractRevisionFromRef(src.repo) ??
      explicitRev;
    const repo = normalizeSecurityRepoRef(src.repo) ?? normalizeSecurityRepoRef(src.url);
    if (!repo) continue;
    repoCandidates.push({ repo, platform, revision });
    const pub = extractPublisherFromRepo(repo);
    if (pub) publisherCandidates.push({ publisher: pub, platform });
  }

  for (const rawRef of [target.modelSourceRef, target.modelName, target.artifactId]) {
    const platform = extractPlatformFromRef(rawRef) ?? explicitPlatform;
    if (platform) targetPlatforms.add(platform);
    const revision = extractRevisionFromRef(rawRef) ?? explicitRev;
    const trimmed = asNonEmptyString(rawRef);
    if (trimmed && !trimmed.includes("/") && !trimmed.includes("\\")) {
      singleSegments.push({ segment: trimmed, platform, revision });
    }
    const repo = normalizeSecurityRepoRef(rawRef);
    if (!repo) continue;
    repoCandidates.push({ repo, platform, revision });
    const pub = extractPublisherFromRepo(repo);
    if (pub) publisherCandidates.push({ publisher: pub, platform });
  }

  const pubPlatforms: Array<string | null> =
    targetPlatforms.size > 0 ? [...targetPlatforms] : [null];
  for (const pub of [target.modelPublisher, target.artifactPublisher]) {
    const c = asNonEmptyString(pub);
    if (!c) continue;
    const low = c.toLowerCase();
    explicitPublishers.add(low);
    for (const platform of pubPlatforms) {
      publisherCandidates.push({ publisher: low, platform });
    }
  }
  for (const pub of explicitPublishers) {
    for (const seg of singleSegments) {
      const combined = normalizeSecurityRepoRef(`${pub}/${seg.segment}`);
      if (!combined) continue;
      const platforms = seg.platform ? [seg.platform] : pubPlatforms;
      for (const platform of platforms) {
        repoCandidates.push({ repo: combined, platform, revision: seg.revision });
      }
    }
  }

  for (const h of [target.sourceManifestSha256, target.artifactSha256]) {
    const n = normalizeSha256Hex(h);
    if (n) fileHashes.add(n);
  }
  const tmpl = normalizeSha256Hex(target.templateSha256);
  if (tmpl) templateHashes.add(tmpl);
  if (
    repoCandidates.length +
      publisherCandidates.length +
      fileHashes.size +
      templateHashes.size ===
    0
  ) {
    return null;
  }

  for (const adv of policy.advisories) {
    if (!isActiveBlockAdvisory(adv)) continue;
    const { match } = adv;
    const advPlatform = asNonEmptyString(adv.platform)?.toLowerCase() ?? null;
    const platformMatches = (candidatePlatform: string | null): boolean =>
      !advPlatform || !candidatePlatform || advPlatform === candidatePlatform;

    const advRepos = new Set(
      (match.repos ?? []).map((r) => normalizeSecurityRepoRef(r) ?? r.toLowerCase()),
    );
    if (adv.scope === "revision" && adv.revision) {
      const targetRev = adv.revision.toLowerCase();
      const matchedRev = repoCandidates.some(
        (c) => advRepos.has(c.repo) && platformMatches(c.platform) && c.revision === targetRev,
      );
      if (matchedRev) return adv;
      continue;
    }
    if (
      advRepos.size > 0 &&
      repoCandidates.some((c) => advRepos.has(c.repo) && platformMatches(c.platform))
    ) {
      return adv;
    }
    if (
      match.publishers?.some((p) => {
        const wanted = p.trim().toLowerCase();
        return publisherCandidates.some(
          (c) => c.publisher === wanted && platformMatches(c.platform),
        );
      })
    ) {
      return adv;
    }
    if (match.file_sha256?.some((h) => { const n = normalizeSha256Hex(h); return n !== null && fileHashes.has(n); })) return adv;
    if (match.template_sha256?.some((h) => { const n = normalizeSha256Hex(h); return n !== null && templateHashes.has(n); })) return adv;
  }
  return null;
}

export function isBlockedBySecurityPolicy(policy: ModelSecurityPolicy | null | undefined, target: SecurityMatchTarget): boolean {
  return matchBlockedModelAdvisory(policy, target) !== null;
}

export function matchBlockedRowAdvisory(row: RowSecurityCandidate, policy?: ModelSecurityPolicy | null): SecurityAdvisory | null {
  if (isActiveBlockAdvisory(row.securityAdvisory)) return row.securityAdvisory;
  if (isActiveBlockAdvisory(row.meta?.securityAdvisory)) return row.meta.securityAdvisory;
  return matchBlockedModelAdvisory(policy, {
    artifactId: row.artifactId, modelName: row.meta?.title,
    modelPublisher: row.meta?.model_publisher, artifactPublisher: row.meta?.artifact_publisher, sources: row.meta?.sources,
  });
}

export function hasSecurityOverrideFlag(raw: unknown, depth = 0): boolean {
  if (depth > 5 || raw === null || raw === undefined || typeof raw !== "object") return false;
  if (Array.isArray(raw)) return raw.some((item) => hasSecurityOverrideFlag(item, depth + 1));
  const obj = asPlainObject(raw);
  if (!obj) return false;
  if (obj.security_override === true) return true;
  const nested = asPlainObject(obj.security);
  if (nested && (nested.override === true || nested.security_override === true)) return true;
  return Object.values(obj).some((v) => Boolean(v && typeof v === "object" && hasSecurityOverrideFlag(v, depth + 1)));
}

export function findBlockedQueryAdvisory(
  query: string,
  policy: ModelSecurityPolicy | null | undefined,
  blockedRows: ReadonlyArray<{ row: RowSecurityCandidate; advisory: SecurityAdvisory }> = [],
): SecurityAdvisory | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const queryLower = trimmed.toLowerCase();
  const direct = matchBlockedModelAdvisory(policy, {
    modelSourceRef: trimmed, modelName: trimmed, modelPublisher: trimmed, artifactId: trimmed, artifactSha256: trimmed, templateSha256: trimmed,
  });
  if (direct) return direct;
  const byId = policy?.advisories.find((a) => isActiveBlockAdvisory(a) && a.id.toLowerCase() === queryLower);
  if (byId) return byId;
  if (queryLower.length >= 4 && policy) {
    const byRepoPart = policy.advisories.find((a) => {
      if (!isActiveBlockAdvisory(a)) return false;
      return Boolean(a.match.repos?.some((r) => {
        const norm = normalizeSecurityRepoRef(r) ?? r.toLowerCase();
        const slash = norm.indexOf("/");
        const owner = slash > 0 ? norm.slice(0, slash) : "";
        const repoName = slash > 0 ? norm.slice(slash + 1) : norm;
        if (owner === queryLower || repoName === queryLower) return true;
        return queryLower.includes("/") && norm.includes(queryLower);
      }));
    });
    if (byRepoPart) return byRepoPart;
  }
  return blockedRows.find(({ row, advisory }) =>
    isActiveBlockAdvisory(advisory) &&
    (row.artifactId.toLowerCase() === queryLower || row.meta?.title?.toLowerCase() === queryLower || advisory.id.toLowerCase() === queryLower),
  )?.advisory ?? null;
}
