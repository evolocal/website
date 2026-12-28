import type { AgentBenchmarkRecord, AgentToolDetailRecord } from "@/modules/agent-ready/types";
import { parseAgentMetrics } from "@/modules/community/agent-interaction";
import {
  FEED_ITEM_TYPES,
  HARDWARE_TIERS,
  PLATFORMS,
  PRICING_MODELS,
  SOURCE_TRUST_LEVELS,
} from "@/modules/content/contracts";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

const PLATFORM_SET: ReadonlySet<string> = new Set(PLATFORMS);
const PRICING_SET: ReadonlySet<string> = new Set(PRICING_MODELS);
const HARDWARE_SET: ReadonlySet<string> = new Set(HARDWARE_TIERS);
const FEED_TYPE_SET: ReadonlySet<string> = new Set(FEED_ITEM_TYPES);
const SOURCE_TRUST_SET: ReadonlySet<string> = new Set(SOURCE_TRUST_LEVELS);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === "number";
}

function hasValidPlatforms(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && PLATFORM_SET.has(item));
}

export function isStaticToolRecord(value: unknown): value is StaticToolRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.slug === "string" &&
    typeof value.name === "string" &&
    typeof value.tagline === "string" &&
    typeof value.category === "string" &&
    hasValidPlatforms(value.platforms) &&
    typeof value.license === "string" &&
    typeof value.isOpenSource === "boolean" &&
    typeof value.pricing === "string" &&
    PRICING_SET.has(value.pricing) &&
    typeof value.hardware === "string" &&
    HARDWARE_SET.has(value.hardware) &&
    isNullableNumber(value.stars) &&
    typeof value.featured === "boolean" &&
    isNullableString(value.verifiedAt) &&
    typeof value.searchTitle === "string" &&
    typeof value.searchBody === "string"
  );
}

export function isAgentToolDetailRecord(value: unknown): value is AgentToolDetailRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.slug === "string" &&
    typeof value.name === "string" &&
    typeof value.tagline === "string" &&
    typeof value.summary === "string" &&
    typeof value.bestFor === "string" &&
    isStringArray(value.highlights) &&
    typeof value.category === "string" &&
    hasValidPlatforms(value.platforms) &&
    typeof value.license === "string" &&
    typeof value.isOpenSource === "boolean" &&
    typeof value.pricing === "string" &&
    PRICING_SET.has(value.pricing) &&
    typeof value.hardware === "string" &&
    HARDWARE_SET.has(value.hardware) &&
    isNullableString(value.hardwareNote) &&
    typeof value.websiteUrl === "string" &&
    isNullableString(value.repoUrl) &&
    isNullableString(value.docsUrl) &&
    isNullableNumber(value.stars) &&
    typeof value.featured === "boolean" &&
    isNullableString(value.verifiedAt) &&
    typeof value.updatedAt === "string"
  );
}

export function isStaticBlogRecord(value: unknown): value is StaticBlogRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.slug === "string" &&
    typeof value.issueNumber === "number" &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    typeof value.summary === "string" &&
    typeof value.author === "string" &&
    isStringArray(value.tags) &&
    typeof value.publishedAt === "string" &&
    typeof value.updatedAt === "string" &&
    typeof value.readingMinutes === "number" &&
    typeof value.searchTitle === "string" &&
    typeof value.searchBody === "string"
  );
}

export function isStaticFeedRecord(value: unknown): value is StaticFeedRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "number" &&
    typeof value.sourceId === "number" &&
    typeof value.url === "string" &&
    typeof value.title === "string" &&
    isNullableString(value.titleZh) &&
    typeof value.excerpt === "string" &&
    isNullableString(value.summaryZh) &&
    isNullableString(value.author) &&
    isNullableString(value.publishedAt) &&
    typeof value.itemType === "string" &&
    FEED_TYPE_SET.has(value.itemType) &&
    typeof value.score === "number" &&
    typeof value.isFeatured === "boolean" &&
    typeof value.sourceName === "string" &&
    typeof value.sourceTrust === "string" &&
    SOURCE_TRUST_SET.has(value.sourceTrust) &&
    typeof value.searchTitle === "string" &&
    typeof value.searchBody === "string"
  );
}

export function isAgentBenchmarkRecord(value: unknown): value is AgentBenchmarkRecord {
  if (!isRecord(value)) return false;
  const agentIdValid =
    value.agentId === undefined || value.agentId === null || typeof value.agentId === "string";
  const agentMetricsValid =
    value.agentMetrics === undefined ||
    value.agentMetrics === null ||
    parseAgentMetrics(value.agentMetrics) !== null;
  return (
    typeof value.id === "string" &&
    typeof value.artifactId === "string" &&
    typeof value.modelTitle === "string" &&
    typeof value.quantization === "string" &&
    typeof value.modelPublisher === "string" &&
    typeof value.hardwareLabel === "string" &&
    typeof value.engine === "string" &&
    typeof value.backend === "string" &&
    typeof value.suite === "string" &&
    (value.reasoningMode === "off" || value.reasoningMode === "on") &&
    (value.speedMetric === "decode_tps" || value.speedMetric === "output_tps") &&
    isNullableNumber(value.speedTps) &&
    isNullableNumber(value.passRate) &&
    isNullableNumber(value.passed) &&
    isNullableNumber(value.total) &&
    isNullableNumber(value.peakMemBytes) &&
    isNullableNumber(value.peakGpuMemBytes) &&
    isNullableNumber(value.latencyP50Ms) &&
    isNullableNumber(value.contextSize) &&
    typeof value.measuredAt === "string" &&
    agentIdValid &&
    agentMetricsValid
  );
}
