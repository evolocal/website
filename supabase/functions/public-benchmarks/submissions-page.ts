import { isRecord } from "./http.ts";
import type { PublicBenchmarksQuery } from "./query.ts";

const DEFAULT_SUBMISSIONS_PAGE_SIZE = 25;

export interface SubmissionPageFetchParams {
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  fetchPage: (from: number, to: number) => Promise<{ rows: unknown[]; count: number | null }>;
}

export interface SubmissionPagedResult {
  rows: unknown[];
  total: number;
  page: number;
  pageSize: number;
  snapshotBefore: string | null;
}

export function resolveAggregateOrder(columns: string, fullOrder: string): string {
  const parts = fullOrder.split(",");
  const filtered = parts.filter((part) => {
    const col = part.split(".")[0] ?? "";
    if (col === "agent_id" && !columns.includes("agent_id")) return false;
    if (col === "context_tier" && !columns.includes("context_tier")) return false;
    if (col === "scenario_id" && !columns.includes("scenario_id")) return false;
    return true;
  });
  return filtered.join(",");
}

export async function fetchSubmissionsPaged(
  params: SubmissionPageFetchParams,
): Promise<SubmissionPagedResult> {
  const pageSize = params.query.pageSize ?? DEFAULT_SUBMISSIONS_PAGE_SIZE;
  const requestedPage = Math.max(1, params.query.page ?? 1);
  const from = (requestedPage - 1) * pageSize;
  const first = await params.fetchPage(from, from + pageSize - 1);
  const total = first.count ?? first.rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  let resolvedPage = Math.min(requestedPage, totalPages);
  let rows = first.rows;
  if (resolvedPage !== requestedPage && total > 0) {
    const clampedFrom = (resolvedPage - 1) * pageSize;
    const clamped = await params.fetchPage(clampedFrom, clampedFrom + pageSize - 1);
    rows = clamped.rows;
  } else if (total === 0) {
    resolvedPage = 1;
  }

  let snapshotBefore = params.query.before;
  if (!snapshotBefore && resolvedPage === 1 && rows.length > 0) {
    const head = rows[0];
    if (isRecord(head) && typeof head.verified_at === "string" && head.verified_at.trim()) {
      snapshotBefore = head.verified_at;
    }
  }

  return {
    rows,
    total,
    page: resolvedPage,
    pageSize,
    snapshotBefore,
  };
}
