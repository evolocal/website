import "server-only";

import { desc, eq, sql } from "drizzle-orm";

import { benchmarkSubmissions, getDatabase, userProfiles } from "@/db";
import type {
  AgentMetricsRecord,
  CategoryScoresRecord,
  SubmissionStatus,
  UserTrustLevel,
} from "@/modules/community/contracts";

interface AdminBenchmarkSpeedScore {
  speedTps: number | null;
  passRate: number | null;
}

interface AdminBenchmarkPassCounts {
  passed: number | null;
  total: number | null;
}

interface AdminBenchmarkReviewState {
  rejectReason: string | null;
  reviewedAt: Date | null;
}

interface AdminBenchmarkAgentExtras {
  categoryScores: CategoryScoresRecord | null;
  agentId: string | null;
  agentMetrics: AgentMetricsRecord | null;
}

export interface AdminBenchmarkRow
  extends AdminBenchmarkSpeedScore,
    AdminBenchmarkPassCounts,
    AdminBenchmarkReviewState,
    AdminBenchmarkAgentExtras {
  id: number;
  userId: string;
  githubLogin: string;
  trustLevel: UserTrustLevel;
  artifactId: string;
  bindingConfidence: string;
  engine: string;
  backend: string;
  suite: string;
  bundleVersion: string;
  scorerVersion: string;
  reasoningMode: string;
  speedMetric: string;
  hardwareLabel: string;
  hardwareClass: string;
  visibility: string;
  note: string;
  status: SubmissionStatus;
  createdAt: Date;
}

export async function getBenchmarkStatusCounts(): Promise<Record<SubmissionStatus, number>> {
  const db = getDatabase();
  const rows = await db
    .select({
      status: benchmarkSubmissions.status,
      count: sql<number>`count(*)::int`,
    })
    .from(benchmarkSubmissions)
    .groupBy(benchmarkSubmissions.status);

  const counts: Record<SubmissionStatus, number> = {
    pending: 0,
    approved: 0,
    rejected: 0,
    withdrawn: 0,
  };
  for (const row of rows) {
    counts[row.status] = row.count;
  }
  return counts;
}

export async function listAdminBenchmarkSubmissions(
  status: SubmissionStatus,
  limit = 100,
): Promise<AdminBenchmarkRow[]> {
  const db = getDatabase();
  const rows = await db
    .select({
      id: benchmarkSubmissions.id,
      userId: benchmarkSubmissions.userId,
      githubLogin: userProfiles.githubLogin,
      trustLevel: userProfiles.trustLevel,
      artifactId: benchmarkSubmissions.artifactId,
      bindingConfidence: benchmarkSubmissions.bindingConfidence,
      engine: benchmarkSubmissions.engine,
      backend: benchmarkSubmissions.backend,
      suite: benchmarkSubmissions.suite,
      bundleVersion: benchmarkSubmissions.bundleVersion,
      scorerVersion: benchmarkSubmissions.scorerVersion,
      reasoningMode: benchmarkSubmissions.reasoningMode,
      speedMetric: benchmarkSubmissions.speedMetric,
      speedTps: benchmarkSubmissions.speedTps,
      passed: benchmarkSubmissions.passed,
      total: benchmarkSubmissions.total,
      passRate: benchmarkSubmissions.passRate,
      hardwareLabel: benchmarkSubmissions.hardwareLabel,
      hardwareClass: benchmarkSubmissions.hardwareClass,
      visibility: benchmarkSubmissions.visibility,
      note: benchmarkSubmissions.note,
      status: benchmarkSubmissions.status,
      rejectReason: benchmarkSubmissions.rejectReason,
      reviewedAt: benchmarkSubmissions.reviewedAt,
      createdAt: benchmarkSubmissions.createdAt,
      categoryScores: benchmarkSubmissions.categoryScores,
      agentId: benchmarkSubmissions.agentId,
      agentMetrics: benchmarkSubmissions.agentMetrics,
    })
    .from(benchmarkSubmissions)
    .innerJoin(userProfiles, eq(userProfiles.userId, benchmarkSubmissions.userId))
    .where(eq(benchmarkSubmissions.status, status))
    .orderBy(desc(benchmarkSubmissions.createdAt), desc(benchmarkSubmissions.id))
    .limit(limit);

  return rows;
}
