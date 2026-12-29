"use client";

import { callAdminApi } from "@/modules/admin/client-api";
import type {
  AdminFeedbackTicket,
  FeedbackCategory,
  FeedbackGitHubRepo,
  FeedbackSource,
  FeedbackStatus,
  FeedbackStatusCounts,
} from "@/modules/community/feedback-contracts";

interface AdminFeedbackListFilterParams {
  status?: FeedbackStatus | "all";
  source?: FeedbackSource | "";
  category?: FeedbackCategory | "";
}

interface AdminFeedbackListSearchParams {
  errorCode?: string;
  q?: string;
}

interface AdminFeedbackListPageParams {
  page?: number;
  pageSize?: number;
  limit?: number;
}

export type AdminFeedbackListParams = AdminFeedbackListFilterParams &
  AdminFeedbackListSearchParams &
  AdminFeedbackListPageParams;

export interface AdminFeedbackListResponse {
  items: AdminFeedbackTicket[];
  total: number;
  page: number;
  pageSize: number;
  counts: FeedbackStatusCounts;
  githubIssuesConfigured: boolean;
}

export interface AdminFeedbackUpdateInput {
  id: number;
  status?: FeedbackStatus;
  adminReply?: string;
  githubIssueUrl?: string;
}

export type AdminCreateGitHubIssueResponse =
  | { ok: true; created: true; ticket: AdminFeedbackTicket; message: string }
  | { ok: true; created: false; alreadyLinked: true; ticket: AdminFeedbackTicket; message: string }
  | { ok: true; created: false; fallbackUrl: string; message: string };

export interface AdminFeedbackAttachmentUrlsResponse {
  ticket_id: number;
  urls: Record<string, string>;
  expires_in: number;
}

export function fetchAdminFeedback(params: AdminFeedbackListParams = {}) {
  const payload: Record<string, unknown> = {};
  if (params.status && params.status !== "all") payload.status = params.status;
  if (params.source) payload.source = params.source;
  if (params.category) payload.category = params.category;
  if (params.errorCode?.trim()) payload.errorCode = params.errorCode.trim();
  if (params.q?.trim()) payload.q = params.q.trim();
  if (params.page) payload.page = params.page;
  if (params.pageSize) payload.pageSize = params.pageSize;
  if (params.limit) payload.limit = params.limit;
  return callAdminApi<AdminFeedbackListResponse>("feedback.list", payload);
}

export function fetchAdminFeedbackById(id: number) {
  return callAdminApi<{ ticket: AdminFeedbackTicket }>("feedback.get", { id });
}

function definedFields(source: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined));
}

export function updateAdminFeedback(input: AdminFeedbackUpdateInput) {
  const payload: Record<string, unknown> = {
    id: input.id,
    ...definedFields({
      status: input.status,
      adminReply: input.adminReply,
      githubIssueUrl: input.githubIssueUrl,
    }),
  };
  return callAdminApi<{ ticket: AdminFeedbackTicket; message: string }>("feedback.update", payload);
}

export function createAdminFeedbackGitHubIssue(id: number, repo: FeedbackGitHubRepo) {
  return callAdminApi<AdminCreateGitHubIssueResponse>("feedback.create_github_issue", { id, repo });
}

export function fetchAdminFeedbackAttachmentUrls(id: number) {
  return callAdminApi<AdminFeedbackAttachmentUrlsResponse>("feedback.attachment_urls", { id });
}
