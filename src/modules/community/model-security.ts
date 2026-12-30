import { createLogger } from "@/lib/logger";
import {
  extractPublisherFromRepo,
  hasSecurityOverrideFlag,
  isActiveBlockAdvisory,
  isBlockedBySecurityPolicy,
  matchBlockedModelAdvisory,
  normalizeSecurityRepoRef,
  normalizeSha256Hex,
  parseModelSecurityPolicy as parseSharedModelSecurityPolicy,
  safeExternalAdvisoryUrl,
  type MalformedSecurityEvent,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
  type SecurityAdvisoryAction,
  type SecurityAdvisoryMatch,
  type SecurityAdvisoryScope,
  type SecurityAdvisoryStatus,
  type SecurityMatchSourceItem,
  type SecurityMatchTarget,
} from "../../../supabase/functions/_shared/contracts/model-security.ts";

export {
  extractPublisherFromRepo,
  hasSecurityOverrideFlag,
  isActiveBlockAdvisory,
  isBlockedBySecurityPolicy,
  matchBlockedModelAdvisory,
  normalizeSecurityRepoRef,
  normalizeSha256Hex,
  safeExternalAdvisoryUrl,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
  type SecurityAdvisoryAction,
  type SecurityAdvisoryMatch,
  type SecurityAdvisoryScope,
  type SecurityAdvisoryStatus,
  type SecurityMatchTarget,
};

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

function logMalformedSecurity(event: MalformedSecurityEvent): void {
  if (event.kind === "policy") {
    logger.warn("model_security_policy_malformed", { reason: event.reason });
    return;
  }
  logger.warn("model_security_advisory_malformed", {
    index: event.index,
    ...(event.advisory_id !== undefined ? { advisory_id: event.advisory_id } : {}),
    reason: event.reason,
  });
}

export function parseModelSecurityPolicy(raw: unknown): ModelSecurityPolicy | null {
  return parseSharedModelSecurityPolicy(raw, logMalformedSecurity);
}

export function matchBlockedRowAdvisory(
  row: RowSecurityCandidate,
  policy?: ModelSecurityPolicy | null,
): SecurityAdvisory | null {
  if (isActiveBlockAdvisory(row.securityAdvisory)) return row.securityAdvisory;
  if (isActiveBlockAdvisory(row.meta?.securityAdvisory)) return row.meta.securityAdvisory;
  return matchBlockedModelAdvisory(policy, {
    artifactId: row.artifactId,
    modelName: row.meta?.title,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    sources: row.meta?.sources,
  });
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
    modelSourceRef: trimmed,
    modelName: trimmed,
    modelPublisher: trimmed,
    artifactId: trimmed,
    artifactSha256: trimmed,
    templateSha256: trimmed,
  });
  if (direct) return direct;
  const byId = policy?.advisories.find(
    (a) => isActiveBlockAdvisory(a) && a.id.toLowerCase() === queryLower,
  );
  if (byId) return byId;
  if (queryLower.length >= 4 && policy) {
    const byRepoPart = policy.advisories.find((a) => {
      if (!isActiveBlockAdvisory(a)) return false;
      return Boolean(
        a.match.repos?.some((r) => {
          const norm = normalizeSecurityRepoRef(r) ?? r.toLowerCase();
          const slash = norm.indexOf("/");
          const owner = slash > 0 ? norm.slice(0, slash) : "";
          const repoName = slash > 0 ? norm.slice(slash + 1) : norm;
          if (owner === queryLower || repoName === queryLower) return true;
          return queryLower.includes("/") && norm.includes(queryLower);
        }),
      );
    });
    if (byRepoPart) return byRepoPart;
  }
  return (
    blockedRows.find(
      ({ row, advisory }) =>
        isActiveBlockAdvisory(advisory) &&
        (row.artifactId.toLowerCase() === queryLower ||
          row.meta?.title?.toLowerCase() === queryLower ||
          advisory.id.toLowerCase() === queryLower),
    )?.advisory ?? null
  );
}
