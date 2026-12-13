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

export interface AdminFeedbackListParams {
  status?: FeedbackStatus | "all";
  source?: FeedbackSource | "";
  category?: FeedbackCategory | "";
  errorCode?: string;
  q?: string;
  limit?: number;
}

export interface AdminFeedbackListResponse {
  items: AdminFeedbackTicket[];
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

export function fetchAdminFeedback(params: AdminFeedbackListParams = {}) {
  const payload: Record<string, unknown> = {};
  if (params.status && params.status !== "all") payload.status = params.status;
  if (params.source) payload.source = params.source;
  if (params.category) payload.category = params.category;
  if (params.errorCode?.trim()) payload.errorCode = params.errorCode.trim();
  if (params.q?.trim()) payload.q = params.q.trim();
  if (params.limit) payload.limit = params.limit;
  return callAdminApi<AdminFeedbackListResponse>("feedback.list", payload);
}

export function updateAdminFeedback(input: AdminFeedbackUpdateInput) {
  const payload: Record<string, unknown> = { id: input.id };
  if (input.status !== undefined) payload.status = input.status;
  if (input.adminReply !== undefined) payload.adminReply = input.adminReply;
  if (input.githubIssueUrl !== undefined) payload.githubIssueUrl = input.githubIssueUrl;
  return callAdminApi<{ ticket: AdminFeedbackTicket; message: string }>("feedback.update", payload);
}

export function createAdminFeedbackGitHubIssue(id: number, repo: FeedbackGitHubRepo) {
  return callAdminApi<AdminCreateGitHubIssueResponse>("feedback.create_github_issue", { id, repo });
}
