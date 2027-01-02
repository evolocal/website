import { AGENT_INTERACTION_SUITE } from "./agent-metrics.ts";

export { AGENT_INTERACTION_SUITE };

export const COMMUNITY_SUBMISSION_SCHEMA_VERSION = "community-submission.v1" as const;

export const SVG_SUITE = "zh-svg-pelican";
export const SMOKE_SUITE = "zh-smoke";
export const OS_OPS_SUITE = "zh-os-ops";
export const VISION_SUITE = "zh-vision";

export const SUPPORTED_SUITE_MAJORS: Record<string, string> = {
  "zh-core": "3",
  [SVG_SUITE]: "1",
  [AGENT_INTERACTION_SUITE]: "2",
  [SMOKE_SUITE]: "3",
  [OS_OPS_SUITE]: "1",
  [VISION_SUITE]: "1",
};

export const RETIRED_AGENT_SCENARIO_IDS: ReadonlySet<string> = new Set([
  "agent-repo-debug-v1",
]);

export const ELIGIBLE_AGENT_COMPLETION_STATUSES: ReadonlySet<string> = new Set([
  "completed",
  "task_failed",
]);

export interface AgentInteractionPassCounts {
  passed?: number | null;
  total?: number | null;
}

export interface AgentInteractionOutcomeInput extends AgentInteractionPassCounts {
  completionStatus?: string | null;
  passRate?: number | null;
  isAggregate?: boolean;
}

export interface AgentInteractionRecordCheck extends AgentInteractionOutcomeInput {
  suite: string;
  bundleVersion: string;
  scenarioId?: string | null;
}

export function isSupportedSuiteBundleVersion(suite: string, bundleVersion: string): boolean {
  const allowed = Object.hasOwn(SUPPORTED_SUITE_MAJORS, suite)
    ? SUPPORTED_SUITE_MAJORS[suite]
    : undefined;
  if (!allowed) return false;
  const major = bundleVersion.split(".")[0];
  return major === allowed;
}

export function isRetiredAgentScenarioId(scenarioId: string | null | undefined): boolean {
  if (typeof scenarioId !== "string") return false;
  const normalized = scenarioId.trim().toLowerCase();
  return normalized.length > 0 && RETIRED_AGENT_SCENARIO_IDS.has(normalized);
}

export function isRetiredAgentInteractionRecord(
  suite: string,
  bundleVersion: string,
  scenarioId?: string | null,
): boolean {
  if (suite.trim().toLowerCase() !== AGENT_INTERACTION_SUITE) return false;
  return (
    !isSupportedSuiteBundleVersion(AGENT_INTERACTION_SUITE, bundleVersion.trim()) ||
    isRetiredAgentScenarioId(scenarioId)
  );
}

export function isEligibleAgentInteractionOutcome(params: AgentInteractionOutcomeInput): boolean {
  const { completionStatus, passed, total, passRate, isAggregate = false } = params;
  if (!completionStatus || !ELIGIBLE_AGENT_COMPLETION_STATUSES.has(completionStatus.trim())) {
    return false;
  }
  const hasPassRate = typeof passRate === "number" && Number.isFinite(passRate);
  if (!hasPassRate || passRate <= 0) return false;
  if (isAggregate) return true;
  const hasPassed = typeof passed === "number" && Number.isFinite(passed);
  const hasTotal = typeof total === "number" && Number.isFinite(total);
  return hasPassed && hasTotal && passed > 0 && total > 0 && passed <= total;
}

export function isDisallowedAgentInteractionRecord(params: AgentInteractionRecordCheck): boolean {
  if (params.suite.trim().toLowerCase() !== AGENT_INTERACTION_SUITE) return false;
  return (
    isRetiredAgentInteractionRecord(params.suite, params.bundleVersion, params.scenarioId) ||
    !isEligibleAgentInteractionOutcome(params)
  );
}

export const SUPPORTED_SCORER_VERSIONS = ["phase2.v3", "phase2.v2", "phase2.v1"] as const;
export const SUPPORTED_SCORER_VERSION_SET: ReadonlySet<string> = new Set(SUPPORTED_SCORER_VERSIONS);

export const MAX_SVG_OUTPUTS = 4;
export const MAX_CATEGORY_SCORES = 16;
export const MAX_CATEGORY_TOTAL = 100_000;

export const SHA256_RE = /^[a-f0-9]{64}$/;
export const SVG_CASE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const CATEGORY_SCORE_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
export const ENGINE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const BACKEND_RE = /^[a-z0-9][a-z0-9._-]{0,31}(?:(?:, |[/+|])[a-z0-9][a-z0-9._-]{0,31}){0,5}$/;
export const HARDWARE_CLASS_RE = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;

export const PASS_RATE_TOLERANCE = 1e-4 + 1e-12;
export const SPEED_ABS_TOLERANCE = 1e-3;
export const SPEED_REL_TOLERANCE = 1e-4;

export function normalizeBackendInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s*([/+|])\s*/g, "$1");
}

export function isConsistentSpeed(speedTps: number, metricTps: number): boolean {
  const tolerance = Math.max(SPEED_ABS_TOLERANCE, Math.abs(speedTps) * SPEED_REL_TOLERANCE);
  return Math.abs(speedTps - metricTps) <= tolerance;
}
