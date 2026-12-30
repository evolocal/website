import {
  asNonEmptyString, asPlainObject, collectMany, extractPlatformFromRef, extractPublisherFromRepo,
  extractRevisionFromRef, hasSecurityOverrideFlag, isPlainObject, normalizeRevisionHex,
  normalizeSecurityRepoRef, normalizeSha256Hex, safeExternalAdvisoryUrl,
} from "./model-security-ref.ts";

export {
  asNonEmptyString, asPlainObject, collectMany, extractPlatformFromRef, extractPublisherFromRepo,
  extractRevisionFromRef, hasSecurityOverrideFlag, isPlainObject, normalizeRevisionHex,
  normalizeSecurityRepoRef, normalizeSha256Hex, safeExternalAdvisoryUrl,
};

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

export interface SecurityMatchSourceItem {
  platform?: string;
  repo: string;
  url?: string;
  revision?: string;
}

interface SecurityMatchArtifactTarget {
  artifactId?: string | null;
  modelSourceRef?: string | null;
  modelName?: string | null;
}

interface SecurityMatchPublisherTarget {
  modelPublisher?: string | null;
  artifactPublisher?: string | null;
  publishers?: ReadonlyArray<string | null | undefined>;
}

interface SecurityMatchLocationTarget {
  platform?: string | null;
  platforms?: ReadonlyArray<string | null | undefined>;
  revision?: string | null;
}

interface SecurityMatchMultiRefTarget {
  revisions?: ReadonlyArray<string | null | undefined>;
  repoRefs?: ReadonlyArray<string | null | undefined>;
  sources?: ReadonlyArray<SecurityMatchSourceItem> | null;
}

interface SecurityMatchDigestTarget {
  sourceManifestSha256?: string | null;
  artifactSha256?: string | null;
  fileHashes?: ReadonlyArray<string | null | undefined>;
}

interface SecurityMatchTemplateTarget {
  templateSha256?: string | null;
  templateHashes?: ReadonlyArray<string | null | undefined>;
}

export type SecurityMatchTarget = SecurityMatchArtifactTarget &
  SecurityMatchPublisherTarget &
  SecurityMatchLocationTarget &
  SecurityMatchMultiRefTarget &
  SecurityMatchDigestTarget &
  SecurityMatchTemplateTarget;

export type MalformedSecurityEvent =
  | { kind: "policy"; reason: "not_an_object" | "invalid_header_or_advisories" }
  | {
      kind: "advisory";
      index: number;
      advisory_id?: string;
      reason: "not_an_object" | "invalid_fields";
    };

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

function parseAdvisory(
  rawItem: unknown,
  index: number,
  onMalformed?: (event: MalformedSecurityEvent) => void,
): SecurityAdvisory | null {
  const e = asPlainObject(rawItem);
  if (!e) {
    onMalformed?.({ kind: "advisory", index, reason: "not_an_object" });
    return null;
  }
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
  const publishers = collectMany(
    (v) => asNonEmptyString(v)?.toLowerCase() ?? null,
    rawMatch?.publishers,
    e.publisher,
  );
  const fileSha = collectMany(normalizeSha256Hex, rawMatch?.file_sha256, e.file_sha256, e.sha256);
  const tmplSha = collectMany(normalizeSha256Hex, rawMatch?.template_sha256, e.template_sha256);
  const revision = normalizeRevisionHex(asNonEmptyString(e.revision));
  const invalidRev = scope === "revision" && (!revision || repos.length === 0);
  if (
    !id || !status || !action || !severity || !summary || invalidRev ||
    repos.length + publishers.length + fileSha.length + tmplSha.length === 0
  ) {
    onMalformed?.({ kind: "advisory", index, advisory_id: id ?? undefined, reason: "invalid_fields" });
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

export function parseModelSecurityPolicy(
  raw: unknown,
  onMalformed?: (event: MalformedSecurityEvent) => void,
): ModelSecurityPolicy | null {
  if (raw === undefined || raw === null) return null;
  const obj = asPlainObject(raw);
  if (!obj) {
    onMalformed?.({ kind: "policy", reason: "not_an_object" });
    return null;
  }
  const schemaVersion = obj.schema_version;
  const definition = asNonEmptyString(obj.definition) ?? undefined;
  const policyVersion = asNonEmptyString(obj.policy_version) ?? definition;
  if (
    typeof schemaVersion !== "number" ||
    !Number.isInteger(schemaVersion) ||
    schemaVersion < 1 ||
    !policyVersion ||
    !Array.isArray(obj.advisories)
  ) {
    onMalformed?.({ kind: "policy", reason: "invalid_header_or_advisories" });
    return null;
  }
  const advisories = obj.advisories
    .map((item, idx) => parseAdvisory(item, idx, onMalformed))
    .filter((item): item is SecurityAdvisory => item !== null);
  const updatedAt = asNonEmptyString(obj.updated_at);
  return {
    schema_version: schemaVersion,
    ...(definition ? { definition } : {}),
    policy_version: policyVersion,
    ...(updatedAt ? { updated_at: updatedAt } : {}),
    advisories,
  };
}

export function isActiveBlockAdvisory(
  advisory: SecurityAdvisory | null | undefined,
): advisory is SecurityAdvisory {
  return Boolean(
    advisory &&
      advisory.status === "active" &&
      (advisory.action === "block" || advisory.severity === "block"),
  );
}

interface RepoCandidate {
  repo: string;
  platform: string | null;
  revision: string | null;
}

interface PublisherCandidate {
  publisher: string;
  platform: string | null;
}

interface SingleSegmentCandidate {
  segment: string;
  platforms: ReadonlyArray<string | null>;
  revisions: ReadonlyArray<string | null>;
}

function pushRepoCandidates(
  repoCandidates: RepoCandidate[],
  publisherCandidates: PublisherCandidate[],
  repo: string,
  platforms: ReadonlyArray<string | null>,
  revisions: ReadonlyArray<string | null>,
): void {
  const pub = extractPublisherFromRepo(repo);
  for (const platform of platforms) {
    for (const revision of revisions) {
      repoCandidates.push({ repo, platform, revision });
    }
    if (pub) publisherCandidates.push({ publisher: pub, platform });
  }
}

export function matchBlockedModelAdvisory(
  policy: ModelSecurityPolicy | null | undefined,
  target: SecurityMatchTarget,
): SecurityAdvisory | null {
  if (!policy || policy.advisories.length === 0) return null;
  const repoCandidates: RepoCandidate[] = [];
  const publisherCandidates: PublisherCandidate[] = [];
  const targetPlatforms = new Set<string>();
  const explicitPublishers = new Set<string>();
  const singleSegments: SingleSegmentCandidate[] = [];
  const fileHashes = new Set<string>();
  const templateHashes = new Set<string>();

  const explicitPlatforms = collectMany(
    (v) => asNonEmptyString(v)?.toLowerCase() ?? null,
    target.platform,
    target.platforms,
  );
  for (const plat of explicitPlatforms) targetPlatforms.add(plat);
  const explicitRevisions = collectMany(normalizeRevisionHex, target.revision, target.revisions);
  const fallbackPlatforms: ReadonlyArray<string | null> =
    explicitPlatforms.length > 0 ? explicitPlatforms : [null];
  const fallbackRevisions: ReadonlyArray<string | null> =
    explicitRevisions.length > 0 ? explicitRevisions : [null];

  for (const src of target.sources ?? []) {
    const srcPlatform =
      asNonEmptyString(src.platform)?.toLowerCase() ??
      extractPlatformFromRef(src.url) ??
      extractPlatformFromRef(src.repo);
    if (srcPlatform) targetPlatforms.add(srcPlatform);
    const platforms: ReadonlyArray<string | null> = srcPlatform ? [srcPlatform] : fallbackPlatforms;
    const srcRev =
      normalizeRevisionHex(src.revision) ??
      extractRevisionFromRef(src.url) ??
      extractRevisionFromRef(src.repo);
    const revisions: ReadonlyArray<string | null> = srcRev ? [srcRev] : fallbackRevisions;
    const repo = normalizeSecurityRepoRef(src.repo) ?? normalizeSecurityRepoRef(src.url);
    if (repo) pushRepoCandidates(repoCandidates, publisherCandidates, repo, platforms, revisions);
  }

  const rawRefs: Array<string | null | undefined> = [
    target.modelSourceRef,
    target.modelName,
    target.artifactId,
    ...(target.repoRefs ?? []),
  ];
  for (const rawRef of rawRefs) {
    const refPlatform = extractPlatformFromRef(rawRef);
    if (refPlatform) targetPlatforms.add(refPlatform);
    const platforms: ReadonlyArray<string | null> = refPlatform ? [refPlatform] : fallbackPlatforms;
    const refRev = extractRevisionFromRef(rawRef);
    const revisions: ReadonlyArray<string | null> = refRev ? [refRev] : fallbackRevisions;
    const trimmed = asNonEmptyString(rawRef);
    if (trimmed && !trimmed.includes("/") && !trimmed.includes("\\")) {
      singleSegments.push({ segment: trimmed, platforms, revisions });
    }
    const repo = normalizeSecurityRepoRef(rawRef);
    if (repo) pushRepoCandidates(repoCandidates, publisherCandidates, repo, platforms, revisions);
  }

  const pubPlatforms: ReadonlyArray<string | null> =
    targetPlatforms.size > 0 ? [...targetPlatforms] : [null];
  const rawPublishers: Array<string | null | undefined> = [
    target.modelPublisher,
    target.artifactPublisher,
    ...(target.publishers ?? []),
  ];
  for (const pub of rawPublishers) {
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
      const segPlatforms = seg.platforms[0] !== null ? seg.platforms : pubPlatforms;
      for (const platform of segPlatforms) {
        for (const revision of seg.revisions) {
          repoCandidates.push({ repo: combined, platform, revision });
        }
      }
    }
  }

  for (const h of [
    target.sourceManifestSha256,
    target.artifactSha256,
    ...(target.fileHashes ?? []),
  ]) {
    const n = normalizeSha256Hex(h);
    if (n) fileHashes.add(n);
  }
  for (const h of [target.templateSha256, ...(target.templateHashes ?? [])]) {
    const n = normalizeSha256Hex(h);
    if (n) templateHashes.add(n);
  }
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
      if (
        repoCandidates.some(
          (c) => advRepos.has(c.repo) && platformMatches(c.platform) && c.revision === targetRev,
        )
      ) {
        return adv;
      }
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
    if (
      match.file_sha256?.some((h) => {
        const n = normalizeSha256Hex(h);
        return n !== null && fileHashes.has(n);
      })
    ) {
      return adv;
    }
    if (
      match.template_sha256?.some((h) => {
        const n = normalizeSha256Hex(h);
        return n !== null && templateHashes.has(n);
      })
    ) {
      return adv;
    }
  }
  return null;
}

export function isBlockedBySecurityPolicy(
  policy: ModelSecurityPolicy | null | undefined,
  target: SecurityMatchTarget,
): boolean {
  return matchBlockedModelAdvisory(policy, target) !== null;
}
