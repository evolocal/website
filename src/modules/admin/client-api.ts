"use client";

import { createLogger, serializeError } from "@/lib/logger";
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
  DashboardResponse,
  SourceRef,
} from "./client-types";

const logger = createLogger("admin:client-api");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseFieldErrors(value: unknown): Record<string, string[]> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, string[]> = {};
  for (const [key, item] of Object.entries(value)) {
    if (Array.isArray(item) && item.every((entry): entry is string => typeof entry === "string")) {
      result[key] = item;
    }
  }
  return result;
}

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

  const rawBody = await response.json().catch(() => ({}));
  if (!response.ok) {
    const body = isRecord(rawBody) ? rawBody : {};
    const rawError = typeof body.error === "string" ? body.error : `请求失败（HTTP ${response.status}）`;
    throw new AdminApiError(rawError, {
      status: response.status,
      code: rawError,
      fieldErrors: parseFieldErrors(body.fieldErrors),
      githubLogin: typeof body.githubLogin === "string" ? body.githubLogin : undefined,
      githubId: typeof body.githubId === "string" ? body.githubId : undefined,
    });
  }

  return rawBody;
}

export async function checkAmIAdmin(): Promise<boolean> {
  const client = getSupabaseBrowserClient();
  if (!client) return false;
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return false;
  const { data, error } = await client.rpc("am_i_admin");
  if (error) {
    logger.error("admin_check_rpc_failed", { error: serializeError(error) });
    return false;
  }
  return data === true;
}

export function fetchAdminMe() {
  return callAdminApi<{ admin: AdminProfile; workflowConfigured: boolean }>("me");
}

export function fetchDashboard() {
  return callAdminApi<DashboardResponse>("dashboard.get");
}

interface QueueFilterFields {
  sourceId?: number;
  itemType?: string;
  q?: string;
}

interface QueueExcludeFields {
  excludeIds?: number[];
}

interface QueuePageFields {
  pageSize?: number;
}

export type QueueSelectAllFilter = { status: FeedItemStatus } & QueueFilterFields & QueueExcludeFields;

export type FetchQueueParams = { status: FeedItemStatus; page: number } & QueueFilterFields & QueuePageFields;

export function fetchQueue(params: FetchQueueParams) {
  return callAdminApi<{
    items: AdminQueueItemRow[];
    total: number;
    page: number;
    pageSize: number;
    counts: Record<FeedItemStatus, number>;
    sources: SourceRef[];
    workflowConfigured: boolean;
  }>("queue.list", { ...params });
}

export function fetchQueueItem(id: number) {
  return callAdminApi<{ item: AdminQueueItemRow }>("queue.get", { id });
}

export function setQueueStatus(ids: number[], status: FeedItemStatus) {
  return callAdminApi<{ message: string; updatedCount?: number }>("queue.setStatus", { ids, status });
}

export function setQueueStatusAllMatching(selectAll: QueueSelectAllFilter, status: FeedItemStatus) {
  return callAdminApi<{ message: string; updatedCount?: number }>("queue.setStatus", { selectAll, status });
}

export function approveAndDeployQueue(ids: number[]) {
  return callAdminApi<{ message: string; updatedCount?: number }>("queue.approveAndDeploy", { ids });
}

export function approveAndDeployQueueAllMatching(selectAll: QueueSelectAllFilter) {
  return callAdminApi<{ message: string; updatedCount?: number }>("queue.approveAndDeploy", { selectAll });
}

export function updateQueueItem(id: number, data: Record<string, unknown>) {
  return callAdminApi<{ message: string }>("queue.update", { id, data });
}

export function deleteQueueItem(id: number) {
  return callAdminApi<{ deleted: boolean }>("queue.delete", { id });
}

interface BenchmarkPageFields {
  page?: number;
  pageSize?: number;
}

interface BenchmarkFilterFields {
  suite?: string;
  q?: string;
}

export function fetchBenchmarks(
  params: { status: SubmissionStatus } & BenchmarkPageFields & BenchmarkFilterFields,
) {
  return callAdminApi<{
    counts: Record<SubmissionStatus, number>;
    items: AdminBenchmarkRow[];
    total: number;
    page: number;
    pageSize: number;
  }>("benchmarks.list", { ...params });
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

export function fetchTools(params: { page: number; pageSize?: number; category?: string; q?: string }) {
  return callAdminApi<{
    items: AdminToolSummaryRow[];
    total: number;
    page: number;
    pageSize: number;
  }>("tools.list", params);
}

export function fetchTool(id: number) {
  return callAdminApi<{ tool: AdminToolDetailRow }>("tools.get", { id });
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

export function fetchSources() {
  return callAdminApi<{ items: AdminSourceRow[] }>("sources.list");
}

export function fetchSource(id: number) {
  return callAdminApi<{
    source: AdminSourceRow;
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

export function fetchIngestRuns(params: { page?: number; pageSize?: number } = {}) {
  return callAdminApi<{
    items: AdminIngestRunRow[];
    total: number;
    page: number;
    pageSize: number;
    workflowConfigured: boolean;
  }>("runs.list", params);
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
