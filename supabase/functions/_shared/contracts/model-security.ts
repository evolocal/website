const SHA256_RE = /^[0-9a-f]{64}$/i;
const REV_RE = /^[0-9a-f]{40}$/i;
const REPO_SEG_RE = /^[A-Za-z0-9._-]+$/;
const HF_HOSTS = new Set([
  "huggingface.co",
  "www.huggingface.co",
  "hf.co",
  "www.hf.co",
  "hf-mirror.com",
  "www.hf-mirror.com",
]);
const MS_HOSTS = new Set(["modelscope.cn", "www.modelscope.cn"]);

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
  revision?: string | null;
}

interface SecurityMatchDigestTarget {
  sources?: ReadonlyArray<{ repo: string; url?: string }> | null;
  sourceManifestSha256?: string | null;
  artifactSha256?: string | null;
}

interface SecurityMatchExtraTarget {
  templateSha256?: string | null;
  repoRefs?: ReadonlyArray<string | null | undefined>;
}

export type SecurityMatchTarget = SecurityMatchArtifactTarget &
  SecurityMatchPublisherTarget &
  SecurityMatchDigestTarget &
  SecurityMatchExtraTarget;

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function asPlainObject(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? value : null;
}

export function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function safeExternalAdvisoryUrl(raw: unknown): string | undefined {
  const text = asNonEmptyString(raw);
  if (!text) return undefined;
  try {
    const parsed = new URL(text);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeSha256Hex(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^sha256:/i, "");
  return SHA256_RE.test(cleaned) ? cleaned.toLowerCase() : null;
}

export function normalizeRevisionHex(raw: string | null | undefined): string | null {
  const text = asNonEmptyString(raw);
  return text && REV_RE.test(text) ? text.toLowerCase() : null;
}

export function extractRevisionFromRef(raw: string | null | undefined): string | null {
  const text = asNonEmptyString(raw);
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
  if (!owner || !repo || owner === "." || owner === ".." || repo === "." || repo === "..") {
    return null;
  }
  return REPO_SEG_RE.test(owner) && REPO_SEG_RE.test(repo)
    ? `${owner.toLowerCase()}/${repo.toLowerCase()}`
    : null;
}

function formatSegPair(segs: readonly string[], offset = 0): string | null {
  const owner = segs[offset];
  const repo = segs[offset + 1];
  return owner !== undefined && repo !== undefined ? formatRepoPair(owner, repo) : null;
}

export function normalizeSecurityRepoRef(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/^ollama:/i, "").trim();
  if (!text) return null;
  if (text.toLowerCase().startsWith("models--")) {
    const parts = text.slice(8).split("--");
    return parts.length === 2 ? formatSegPair(parts) : null;
  }
  const clean = text.split(/[?#]/, 1)[0] ?? "";
  const lower = clean.toLowerCase();
  if (lower.startsWith("hf://") || lower.startsWith("modelscope://")) {
    const segs = clean.slice(clean.indexOf("://") + 3).split("/").filter(Boolean);
    if (lower.startsWith("modelscope://") && segs[0]?.toLowerCase() === "models") segs.shift();
    return formatSegPair(segs);
  }
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const parsed = new URL(text);
      const host = parsed.hostname.toLowerCase();
      const segs = parsed.pathname.split("/").filter(Boolean);
      if (HF_HOSTS.has(host)) return formatSegPair(segs);
      if (MS_HOSTS.has(host)) {
        if (segs[0]?.toLowerCase() === "models") segs.shift();
        return formatSegPair(segs);
      }
      return null;
    } catch {
      return null;
    }
  }
  const segs = clean.split("/").filter(Boolean);
  const first = segs[0]?.toLowerCase();
  if (segs.length >= 3 && first !== undefined) {
    if (HF_HOSTS.has(first)) return formatSegPair(segs, 1);
    if (MS_HOSTS.has(first)) {
      const off = segs[1]?.toLowerCase() === "models" ? 2 : 1;
      return formatSegPair(segs, off);
    }
    return null;
  }
  return segs.length === 2 && !clean.includes("://") ? formatSegPair(segs) : null;
}

export function extractPublisherFromRepo(repo: string): string {
  const idx = repo.indexOf("/");
  return idx > 0 ? repo.slice(0, idx).toLowerCase() : "";
}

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
  const publishers = collectMany((v) => asNonEmptyString(v)?.toLowerCase() ?? null, rawMatch?.publishers, e.publisher);
  const fileSha = collectMany(normalizeSha256Hex, rawMatch?.file_sha256, e.file_sha256, e.sha256);
  const tmplSha = collectMany(normalizeSha256Hex, rawMatch?.template_sha256, e.template_sha256);
  const revision = normalizeRevisionHex(asNonEmptyString(e.revision));
  const invalidRev = scope === "revision" && (!revision || repos.length === 0);
  if (!id || !status || !action || !severity || !summary || invalidRev || repos.length + publishers.length + fileSha.length + tmplSha.length === 0) {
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

export function matchBlockedModelAdvisory(
  policy: ModelSecurityPolicy | null | undefined,
  target: SecurityMatchTarget,
): SecurityAdvisory | null {
  if (!policy || policy.advisories.length === 0) return null;
  const repos = new Set<string>();
  const publishers = new Set<string>();
  const explicitPublishers = new Set<string>();
  const singleSegments = new Set<string>();
  const revisions = new Set<string>();
  const fileHashes = new Set<string>();
  const templateHashes = new Set<string>();
  const rawRefs: Array<string | null | undefined> = [
    target.modelSourceRef,
    target.modelName,
    target.artifactId,
    ...(target.repoRefs ?? []),
    ...(target.sources ?? []).flatMap((s) => [s.repo, s.url]),
  ];
  for (const rawRef of rawRefs) {
    const rev = extractRevisionFromRef(rawRef);
    if (rev) revisions.add(rev);
    const trimmed = asNonEmptyString(rawRef);
    if (trimmed && !trimmed.includes("/") && !trimmed.includes("\\")) singleSegments.add(trimmed);
    const norm = normalizeSecurityRepoRef(rawRef);
    if (!norm) continue;
    repos.add(norm);
    const pub = extractPublisherFromRepo(norm);
    if (pub) publishers.add(pub);
  }
  const explicitRev = normalizeRevisionHex(target.revision);
  if (explicitRev) revisions.add(explicitRev);
  for (const pub of [target.modelPublisher, target.artifactPublisher]) {
    const c = asNonEmptyString(pub);
    if (!c) continue;
    const low = c.toLowerCase();
    publishers.add(low);
    explicitPublishers.add(low);
  }
  for (const pub of explicitPublishers) {
    for (const seg of singleSegments) {
      const combined = normalizeSecurityRepoRef(`${pub}/${seg}`);
      if (combined) repos.add(combined);
    }
  }
  for (const h of [target.sourceManifestSha256, target.artifactSha256]) {
    const n = normalizeSha256Hex(h);
    if (n) fileHashes.add(n);
  }
  const tmpl = normalizeSha256Hex(target.templateSha256);
  if (tmpl) templateHashes.add(tmpl);
  if (repos.size + publishers.size + fileHashes.size + templateHashes.size === 0) return null;

  for (const adv of policy.advisories) {
    if (!isActiveBlockAdvisory(adv)) continue;
    const { match } = adv;
    const repoMatched = Boolean(
      match.repos?.some((r) => repos.has(normalizeSecurityRepoRef(r) ?? r.toLowerCase())),
    );
    if (adv.scope === "revision" && adv.revision) {
      if (repoMatched && revisions.has(adv.revision.toLowerCase())) return adv;
      continue;
    }
    if (repoMatched) return adv;
    if (match.publishers?.some((p) => publishers.has(p.trim().toLowerCase()))) return adv;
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

export function hasSecurityOverrideFlag(raw: unknown, depth = 0): boolean {
  if (depth > 5 || raw === null || raw === undefined || typeof raw !== "object") return false;
  if (Array.isArray(raw)) return raw.some((item) => hasSecurityOverrideFlag(item, depth + 1));
  const obj = asPlainObject(raw);
  if (!obj) return false;
  if (obj.security_override === true) return true;
  const nested = asPlainObject(obj.security);
  if (nested && (nested.override === true || nested.security_override === true)) return true;
  return Object.values(obj).some((v) =>
    Boolean(v && typeof v === "object" && hasSecurityOverrideFlag(v, depth + 1)),
  );
}
