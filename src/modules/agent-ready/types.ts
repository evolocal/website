import type { Locale } from "@/lib/i18n/config";
import type { AgentMetricsRecord } from "@/modules/community/agent-interaction";
import type { HardwareTier, Platform, PricingModel } from "@/modules/content/contracts";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

interface AgentToolDetailLinks {
  websiteUrl: string;
  repoUrl: string | null;
  docsUrl: string | null;
}

interface AgentToolDetailCatalogState {
  hardwareNote: string | null;
  stars: number | null;
  verifiedAt: string | null;
}

export interface AgentToolDetailRecord
  extends AgentToolDetailLinks,
    AgentToolDetailCatalogState {
  slug: string;
  name: string;
  tagline: string;
  summary: string;
  bestFor: string;
  highlights: string[];
  category: string;
  platforms: Platform[];
  license: string;
  isOpenSource: boolean;
  pricing: PricingModel;
  hardware: HardwareTier;
  featured: boolean;
  updatedAt: string;
}

export interface AgentBlogPostRecord extends StaticBlogRecord {
  body: string;
}

interface AgentBenchmarkThroughput {
  speedTps: number | null;
  passRate: number | null;
  latencyP50Ms: number | null;
}

interface AgentBenchmarkCapacity {
  passed: number | null;
  total: number | null;
  contextSize: number | null;
}

interface AgentBenchmarkMemory {
  peakMemBytes: number | null;
  peakGpuMemBytes: number | null;
}

interface AgentBenchmarkAgentExtras {
  agentId?: string | null;
  agentMetrics?: AgentMetricsRecord | null;
}

export interface AgentBenchmarkRecord
  extends AgentBenchmarkThroughput,
    AgentBenchmarkCapacity,
    AgentBenchmarkMemory,
    AgentBenchmarkAgentExtras {
  id: string;
  artifactId: string;
  modelTitle: string;
  quantization: string;
  modelPublisher: string;
  hardwareLabel: string;
  engine: string;
  backend: string;
  suite: string;
  reasoningMode: "off" | "on";
  speedMetric: "decode_tps" | "output_tps";
  measuredAt: string;
}

export interface StaticToolsFullPayload {
  tools: AgentToolDetailRecord[];
}

export interface StaticBenchmarksPayload {
  benchmarks: AgentBenchmarkRecord[];
  sha256: string | null;
  generatedAt: string;
}

export interface AgentSiteSnapshot {
  tools: StaticToolRecord[];
  toolDetails: AgentToolDetailRecord[];
  blogEn: AgentBlogPostRecord[];
  blogZh: AgentBlogPostRecord[];
  feed: StaticFeedRecord[];
  benchmarks: AgentBenchmarkRecord[];
  generatedAt: string;
}

export interface AgentDataProvider {
  getTools(): Promise<StaticToolRecord[]>;
  getToolDetails(): Promise<AgentToolDetailRecord[]>;
  getToolDetail(slug: string): Promise<AgentToolDetailRecord | null>;
  getBlogPosts(locale: Locale): Promise<StaticBlogRecord[]>;
  getFeed(): Promise<StaticFeedRecord[]>;
  getBenchmarks(): Promise<AgentBenchmarkRecord[]>;
}
