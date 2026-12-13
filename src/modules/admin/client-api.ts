"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { SubmissionStatus, UserTrustLevel } from "@/modules/community/contracts";
import type { FeedItemStatus } from "@/modules/content/contracts";

import type {
  AdminBenchmarkRow,
  AdminGithubAccountRow,
  AdminIngestRunRow,
  AdminProfile,
  AdminQueueItemRow,
  AdminSourceRow,
  AdminToolDetailRow,
  AdminToolSummaryRow,
  AdminTopicDetailRow,
  AdminTopicSummaryRow,
  DashboardResponse,
  SourceRef,
  TopicRef,
} from "./client-types";

export class AdminApiError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string[]>;
  githubLogin?: string;
  githubId?: string;

  constructor(
    message: string,
    options: {
      status: number;
      code: string;
      fieldErrors?: Record<string, string[]>;
      githubLogin?: string;
      githubId?: string;
    },
  ) {
    super(message);
    this.name = "AdminApiError";
    this.status = options.status;
    this.code = options.code;
    this.fieldErrors = options.fieldErrors;
    this.githubLogin = options.githubLogin;
    this.githubId = options.githubId;
  }
}

export async function callAdminApi<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const client = getSupabaseBrowserClient();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!client || !url || !publishableKey) {
    throw new AdminApiError("未配置 Supabase 连接。", { status: 500, code: "not_configured" });
  }

  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new AdminApiError("请先使用 GitHub 登录。", { status: 401, code: "unauthenticated" });
  }

  const endpoint = `${url.replace(/\/$/, "")}/functions/v1/admin-api`;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: publishableKey,
      },
      body: JSON.stringify({ action, payload }),
    });
  } catch (err) {
    throw new AdminApiError(
      err instanceof Error ? `网络请求失败：${err.message}` : "无法连接到管理后台服务。",
      { status: 0, code: "network_error" },
    );
  }

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const rawError = typeof body.error === "string" ? body.error : `请求失败（HTTP ${response.status}）`;
    throw new AdminApiError(rawError, {
      status: response.status,
      code: rawError,
      fieldErrors:
        body.fieldErrors && typeof body.fieldErrors === "object"
          ? (body.fieldErrors as Record<string, string[]>)
          : undefined,
      githubLogin: typeof body.githubLogin === "string" ? body.githubLogin : undefined,
      githubId: typeof body.githubId === "string" ? body.githubId : undefined,
    });
  }

  return body as T;
}

export async function checkAmIAdmin(): Promise<boolean> {
  const client = getSupabaseBrowserClient();
  if (!client) return false;
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return false;
  const { data, error } = await client.rpc("am_i_admin");
  if (error) return false;
  return data === true;
}

export function fetchAdminMe() {
  return callAdminApi<{ admin: AdminProfile; workflowConfigured: boolean }>("me");
}

export function fetchDashboard() {
  return callAdminApi<DashboardResponse>("dashboard.get");
}

export function fetchQueue(params: {
  status: FeedItemStatus;
  page: number;
  sourceId?: number;
  itemType?: string;
  q?: string;
}) {
  return callAdminApi<{
    items: AdminQueueItemRow[];
    total: number;
    page: number;
    pageSize: number;
    counts: Record<FeedItemStatus, number>;
    sources: SourceRef[];
    workflowConfigured: boolean;
  }>("queue.list", params);
}

export function fetchQueueItem(id: number) {
  return callAdminApi<{ item: AdminQueueItemRow; topics: TopicRef[] }>("queue.get", { id });
}

export function setQueueStatus(ids: number[], status: FeedItemStatus) {
  return callAdminApi<{ message: string }>("queue.setStatus", { ids, status });
}

export function approveAndDeployQueue(ids: number[]) {
  return callAdminApi<{ message: string }>("queue.approveAndDeploy", { ids });
}

export function updateQueueItem(id: number, data: Record<string, unknown>) {
  return callAdminApi<{ message: string }>("queue.update", { id, data });
}

export function deleteQueueItem(id: number) {
  return callAdminApi<{ deleted: boolean }>("queue.delete", { id });
}

export function fetchBenchmarks(status: SubmissionStatus) {
  return callAdminApi<{
    counts: Record<SubmissionStatus, number>;
    items: AdminBenchmarkRow[];
  }>("benchmarks.list", { status });
}

export function approveBenchmark(id: number) {
  return callAdminApi<{ message: string }>("benchmarks.approve", { id });
}

export function rejectBenchmark(id: number, reason: string) {
  return callAdminApi<{ message: string }>("benchmarks.reject", { id, reason });
}

export function setUserTrustLevel(userId: string, trustLevel: UserTrustLevel) {
  return callAdminApi<{ message: string }>("benchmarks.setTrustLevel", { userId, trustLevel });
}

export function fetchTools(params: { page: number; category?: string; q?: string }) {
  return callAdminApi<{
    items: AdminToolSummaryRow[];
    total: number;
    page: number;
    pageSize: number;
  }>("tools.list", params);
}

export function fetchToolMeta() {
  return callAdminApi<{ topics: TopicRef[] }>("tools.meta");
}

export function fetchTool(id: number) {
  return callAdminApi<{ tool: AdminToolDetailRow; topics: TopicRef[] }>("tools.get", { id });
}

export function createToolApi(data: Record<string, unknown>) {
  return callAdminApi<{ id: number; message: string }>("tools.create", { data });
}

export function updateToolApi(id: number, data: Record<string, unknown>) {
  return callAdminApi<{ message: string }>("tools.update", { id, data });
}

export function setToolPublishedApi(id: number, published: boolean) {
  return callAdminApi<{ published: boolean }>("tools.setPublished", { id, published });
}

export function deleteToolApi(id: number) {
  return callAdminApi<{ deleted: boolean }>("tools.delete", { id });
}

export function fetchTopics() {
  return callAdminApi<{ items: AdminTopicSummaryRow[] }>("topics.list");
}

export function fetchTopic(id: number) {
  return callAdminApi<{ topic: AdminTopicDetailRow }>("topics.get", { id });
}

export function createTopicApi(data: Record<string, unknown>) {
  return callAdminApi<{ id: number; message: string }>("topics.create", { data });
}

export function updateTopicApi(id: number, data: Record<string, unknown>) {
  return callAdminApi<{ message: string }>("topics.update", { id, data });
}

export function setTopicPublishedApi(id: number, published: boolean) {
  return callAdminApi<{ published: boolean }>("topics.setPublished", { id, published });
}

export function deleteTopicApi(id: number) {
  return callAdminApi<{ deleted: boolean }>("topics.delete", { id });
}

export function fetchSources() {
  return callAdminApi<{ items: AdminSourceRow[] }>("sources.list");
}

export function fetchSourceMeta() {
  return callAdminApi<{ topics: TopicRef[] }>("sources.meta");
}

export function fetchSource(id: number) {
  return callAdminApi<{
    source: AdminSourceRow;
    topics: TopicRef[];
    feedCounts: { total: number; approved: number };
  }>("sources.get", { id });
}

export function createSourceApi(data: Record<string, unknown>) {
  return callAdminApi<{ id: number; message: string }>("sources.create", { data });
}

export function updateSourceApi(id: number, data: Record<string, unknown>) {
  return callAdminApi<{ message: string }>("sources.update", { id, data });
}

export function setSourceEnabledApi(id: number, enabled: boolean) {
  return callAdminApi<{ enabled: boolean }>("sources.setEnabled", { id, enabled });
}

export function setSourceAutoApproveApi(id: number, autoApprove: boolean) {
  return callAdminApi<{ autoApprove: boolean }>("sources.setAutoApprove", { id, autoApprove });
}

export function deleteSourceApi(id: number) {
  return callAdminApi<{ deleted: boolean }>("sources.delete", { id });
}

export function fetchIngestRuns(limit = 40) {
  return callAdminApi<{ items: AdminIngestRunRow[]; workflowConfigured: boolean }>("runs.list", { limit });
}

export function triggerDeployApi() {
  return callAdminApi<{ message: string }>("workflows.triggerDeploy");
}

export function triggerIngestApi(forceDeploy = false) {
  return callAdminApi<{ message: string }>("workflows.triggerIngest", { forceDeploy });
}

export function fetchAdmins() {
  return callAdminApi<{ items: AdminGithubAccountRow[] }>("admins.list");
}

export function addAdminApi(input: { githubLogin?: string; githubId?: string; note?: string }) {
  return callAdminApi<{ item: AdminGithubAccountRow; message: string }>("admins.add", input);
}

export function toggleAdminApi(id: number, enabled: boolean) {
  return callAdminApi<{ enabled: boolean }>("admins.toggle", { id, enabled });
}
