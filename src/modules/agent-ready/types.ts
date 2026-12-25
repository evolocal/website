import type { Locale } from "@/lib/i18n/config";
import type { AgentMetricsRecord } from "@/modules/community/agent-interaction";
import type { HardwareTier, Platform, PricingModel } from "@/modules/content/contracts";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";

export interface AgentToolDetailRecord {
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
  hardwareNote: string | null;
  websiteUrl: string;
  repoUrl: string | null;
  docsUrl: string | null;
  stars: number | null;
  featured: boolean;
  verifiedAt: string | null;
  updatedAt: string;
}

export interface AgentBlogPostRecord extends StaticBlogRecord {
  body: string;
}

export interface AgentBenchmarkRecord {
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
  speedTps: number | null;
  passRate: number | null;
  passed: number | null;
  total: number | null;
  peakMemBytes: number | null;
  peakGpuMemBytes: number | null;
  latencyP50Ms: number | null;
  contextSize: number | null;
  measuredAt: string;
  agentId?: string | null;
  agentMetrics?: AgentMetricsRecord | null;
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
