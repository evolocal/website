"use client";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import type {
  MyBenchmarkSubmission,
  PublicBenchmarkSubmission,
  PublicBenchmarkSvg,
} from "@/modules/community/contracts";
import { SVG_SUITE } from "@/modules/community/suites";

import {
  MY_SUBMISSION_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
  SVG_GALLERY_PROJECTIONS,
  isPlainObject,
  isRangeOutOfBoundsError,
  isRowArray,
  withColumnFallbacks,
} from "./client-api-projections";
import type { GalleryCursor } from "./gallery-paging";

const SMOKE_SUITE = "zh-smoke";
const DEFAULT_TIMEOUT_MS = 12_000;

async function loadSupabaseBrowserClient() {
  const { getSupabaseBrowserClient } = await import("@/lib/supabase-browser");
  return getSupabaseBrowserClient();
}

export interface PagedSubmissionsResult {
  items: PublicBenchmarkSubmission[];
  total: number;
  page: number;
  pageSize: number;
  snapshotBefore: string | null;
}

export interface MySubmissionsPageResult {
  items: MyBenchmarkSubmission[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PublicUserSubmissionsPageResult {
  items: PublicBenchmarkSubmission[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PelicanCursorPageResult {
  rows: PublicBenchmarkSvg[];
  total: number | null;
  snapshotBefore: string | null;
}

function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function quoteFilter(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function parsePagedSubmissionsEdgeBody(raw: unknown): PagedSubmissionsResult | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.submissions)) return null;
  if (
    typeof raw.submissionTotal !== "number" ||
    !Number.isSafeInteger(raw.submissionTotal) ||
    raw.submissionTotal < 0 ||
    typeof raw.page !== "number" ||
    !Number.isSafeInteger(raw.page) ||
    raw.page < 1 ||
    typeof raw.pageSize !== "number" ||
    !Number.isSafeInteger(raw.pageSize) ||
    raw.pageSize < 1
  ) {
    return null;
  }
  if (!isRowArray<PublicBenchmarkSubmission>(raw.submissions)) return null;
  const snapshotBefore =
    typeof raw.snapshotBefore === "string" && raw.snapshotBefore.trim()
      ? raw.snapshotBefore
      : null;
  return {
    items: raw.submissions,
    total: raw.submissionTotal,
    page: raw.page,
    pageSize: raw.pageSize,
    snapshotBefore,
  };
}

interface PagedSubmissionsPaging {
  page?: number;
  pageSize?: number;
  before?: string | null;
}

interface PagedSubmissionsFilters {
  suite?: string;
  excludeSmoke?: boolean;
  q?: string;
}

interface PagedSubmissionsTransport {
  signal?: AbortSignal;
}

export type FetchPublicSubmissionsPagedParams = PagedSubmissionsPaging &
  PagedSubmissionsFilters &
  PagedSubmissionsTransport;

export async function fetchPublicSubmissionsPaged(
  params: FetchPublicSubmissionsPagedParams,
): Promise<PagedSubmissionsResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 25), 1), 100);
  const requestedPage = Math.max(1, Math.trunc(params.page ?? 1));
  const suite = params.suite?.trim().toLowerCase() || "";
  const q = params.q?.trim().slice(0, 120) || "";
  const before = params.before?.trim() || "";
  const excludeSmoke = Boolean(params.excludeSmoke);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  let edgeError: Error | null = null;
  if (supabaseUrl) {
    const query = new URLSearchParams({
      scope: "submissions",
      page: String(requestedPage),
      page_size: String(pageSize),
    });
    if (suite && suite !== "all") query.set("suite", suite);
    else if (excludeSmoke) query.set("exclude_smoke", "1");
    if (q) query.set("q", q);
    if (before) query.set("before", before);

    const endpoint = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/public-benchmarks?${query.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort();
    params.signal?.addEventListener("abort", onExternalAbort, { once: true });
    try {
      const res = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (res.ok) {
        const parsed = parsePagedSubmissionsEdgeBody(await res.json());
        if (parsed) return parsed;
      } else {
        edgeError = new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      if (params.signal?.aborted) throw err;
      edgeError = err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
      params.signal?.removeEventListener("abort", onExternalAbort);
    }
  }

  const client = await loadSupabaseBrowserClient();
  if (!client) {
    if (edgeError) throw edgeError;
    return { items: [], total: 0, page: 1, pageSize, snapshotBefore: before || null };
  }

  return withColumnFallbacks(
    "public_benchmark_submissions",
    PUBLIC_SUBMISSION_PROJECTIONS,
    async (columns) => {
      const build = (from: number, to: number) => {
        let query = client
          .from("public_benchmark_submissions")
          .select(columns, { count: "exact" });
        if (suite && suite !== "all") {
          query = query.eq("suite", suite);
        } else if (excludeSmoke) {
          query = query.not("suite", "in", `(${SVG_SUITE},${SMOKE_SUITE})`);
        } else {
          query = query.neq("suite", SVG_SUITE);
        }
        if (before) query = query.lte("verified_at", before);
        if (q) {
          const pattern = quoteFilter(`%${escapeIlike(q)}%`);
          query = query.or(
            [
              `model_title.ilike.${pattern}`,
              `artifact_id.ilike.${pattern}`,
              `hardware_label.ilike.${pattern}`,
              `engine.ilike.${pattern}`,
              `submitter_login.ilike.${pattern}`,
            ].join(","),
          );
        }
        return query
          .order("verified_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
      };

      const from = (requestedPage - 1) * pageSize;
      const first = await build(from, from + pageSize - 1);
      let rows = isRowArray<PublicBenchmarkSubmission>(first.data) ? first.data : [];
      let total = first.count ?? rows.length;
      let resolvedPage = requestedPage;

      if (first.error && isRangeOutOfBoundsError(first.error)) {
        const probe = await build(0, 0);
        if (probe.error && !isRangeOutOfBoundsError(probe.error)) {
          throw new Error(probe.error.message);
        }
        total = probe.count ?? 0;
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        if (total > 0) {
          const retryFrom = (resolvedPage - 1) * pageSize;
          const retry = await build(retryFrom, retryFrom + pageSize - 1);
          if (retry.error) throw new Error(retry.error.message);
          rows = isRowArray<PublicBenchmarkSubmission>(retry.data) ? retry.data : [];
          if (typeof retry.count === "number") total = retry.count;
        } else {
          rows = [];
        }
      } else if (first.error) {
        throw new Error(first.error.message);
      } else if (total > 0 && from >= total) {
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        const retryFrom = (resolvedPage - 1) * pageSize;
        const retry = await build(retryFrom, retryFrom + pageSize - 1);
        if (retry.error) throw new Error(retry.error.message);
        rows = isRowArray<PublicBenchmarkSubmission>(retry.data) ? retry.data : [];
        if (typeof retry.count === "number") total = retry.count;
      } else if (total === 0) {
        resolvedPage = 1;
      }

      const snapshotBefore =
        before || (resolvedPage === 1 && rows.length > 0 ? rows[0]?.verified_at ?? null : null);
      return { items: rows, total, page: resolvedPage, pageSize, snapshotBefore };
    },
  );
}

export async function fetchPublicBenchmarkSvgsCursor(options: {
  pageSize?: number;
  cursor?: GalleryCursor | null;
  before?: string | null;
} = {}): Promise<PelicanCursorPageResult> {
  const client = await loadSupabaseBrowserClient();
  if (!client) return { rows: [], total: 0, snapshotBefore: options.before ?? null };
  const pageSize = Math.min(Math.max(Math.trunc(options.pageSize ?? 24), 1), 60);
  const isFirst = !options.cursor;

  return withColumnFallbacks("public_benchmark_svgs", SVG_GALLERY_PROJECTIONS, async (columns) => {
    let query = client
      .from("public_benchmark_svgs")
      .select(columns, isFirst ? { count: "exact" } : undefined);

    if (options.before) {
      query = query.lte("verified_at", options.before);
    }

    if (options.cursor) {
      const v = quoteFilter(options.cursor.verifiedAt);
      const s = options.cursor.submissionId;
      const c = quoteFilter(options.cursor.caseId);
      query = query.or(
        `verified_at.lt.${v},and(verified_at.eq.${v},submission_id.lt.${s}),and(verified_at.eq.${v},submission_id.eq.${s},case_id.gt.${c})`,
      );
    }

    const { data, error, count } = await query
      .order("verified_at", { ascending: false })
      .order("submission_id", { ascending: false })
      .order("case_id", { ascending: true })
      .limit(pageSize);

    if (error) throw new Error(error.message);
    const rows = isRowArray<PublicBenchmarkSvg>(data) ? data : [];
    const snapshotBefore =
      options.before ?? (isFirst && rows.length > 0 ? rows[0]?.verified_at ?? null : null);
    return { rows, total: isFirst ? count : null, snapshotBefore };
  });
}

export async function fetchPublicBenchmarkSvgById(
  submissionId: number,
  caseId: string,
): Promise<PublicBenchmarkSvg | null> {
  if (!Number.isSafeInteger(submissionId) || submissionId <= 0 || !caseId.trim()) {
    return null;
  }
  const client = await loadSupabaseBrowserClient();
  if (!client) {
    return null;
  }

  return withColumnFallbacks("public_benchmark_svgs", SVG_GALLERY_PROJECTIONS, async (columns) => {
    const { data, error } = await client
      .from("public_benchmark_svgs")
      .select(columns)
      .eq("submission_id", submissionId)
      .eq("case_id", caseId.trim())
      .limit(1);
    if (error) throw new Error(error.message);
    const rows = isRowArray<PublicBenchmarkSvg>(data) ? data : [];
    return rows[0] ?? null;
  });
}

export async function fetchMySubmissionsPaged(options: {
  page?: number;
  pageSize?: number;
  locale?: Locale;
} = {}): Promise<MySubmissionsPageResult> {
  const locale = options.locale ?? DEFAULT_LOCALE;
  const client = await loadSupabaseBrowserClient();
  if (!client) {
    throw new Error(getCommunityMessages(locale).clientApi.supabaseNotConfigured);
  }
  const pageSize = Math.min(Math.max(Math.trunc(options.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(1, Math.trunc(options.page ?? 1));

  return withColumnFallbacks("benchmark_submissions", MY_SUBMISSION_PROJECTIONS, async (columns) => {
    const queryRange = (from: number, to: number) =>
      client
        .from("benchmark_submissions")
        .select(columns, { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);

    const from = (requestedPage - 1) * pageSize;
    const first = await queryRange(from, from + pageSize - 1);
    let rows = isRowArray<MyBenchmarkSubmission>(first.data) ? first.data : [];
    let total = first.count ?? rows.length;
    let resolvedPage = requestedPage;

    if (first.error && isRangeOutOfBoundsError(first.error)) {
      const probe = await queryRange(0, 0);
      if (probe.error && !isRangeOutOfBoundsError(probe.error)) {
        throw new Error(probe.error.message);
      }
      total = probe.count ?? 0;
      resolvedPage = Math.max(1, Math.ceil(total / pageSize));
      if (total > 0) {
        const retryFrom = (resolvedPage - 1) * pageSize;
        const retry = await queryRange(retryFrom, retryFrom + pageSize - 1);
        if (retry.error) throw new Error(retry.error.message);
        rows = isRowArray<MyBenchmarkSubmission>(retry.data) ? retry.data : [];
        if (typeof retry.count === "number") total = retry.count;
      } else {
        rows = [];
      }
    } else if (first.error) {
      throw new Error(first.error.message);
    } else if (total > 0 && from >= total) {
      resolvedPage = Math.max(1, Math.ceil(total / pageSize));
      const retryFrom = (resolvedPage - 1) * pageSize;
      const retry = await queryRange(retryFrom, retryFrom + pageSize - 1);
      if (retry.error) throw new Error(retry.error.message);
      rows = isRowArray<MyBenchmarkSubmission>(retry.data) ? retry.data : [];
      if (typeof retry.count === "number") total = retry.count;
    } else if (total === 0) {
      resolvedPage = 1;
    }

    return { items: rows, total, page: resolvedPage, pageSize };
  });
}

export async function fetchPublicUserSubmissionsPaged(options: {
  login: string;
  page?: number;
  pageSize?: number;
}): Promise<PublicUserSubmissionsPageResult> {
  const pageSize = Math.min(Math.max(Math.trunc(options.pageSize ?? 25), 1), 100);
  const requestedPage = Math.max(1, Math.trunc(options.page ?? 1));
  const client = await loadSupabaseBrowserClient();
  const trimmedLogin = options.login.trim();
  if (!client || !trimmedLogin) {
    return { items: [], total: 0, page: 1, pageSize };
  }

  return withColumnFallbacks(
    "public_benchmark_submissions",
    PUBLIC_SUBMISSION_PROJECTIONS,
    async (columns) => {
      const queryRange = (from: number, to: number) =>
        client
          .from("public_benchmark_submissions")
          .select(columns, { count: "exact" })
          .neq("suite", SVG_SUITE)
          .eq("visibility", "public")
          .eq("submitter_login", trimmedLogin)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);

      const from = (requestedPage - 1) * pageSize;
      const first = await queryRange(from, from + pageSize - 1);
      let rows = isRowArray<PublicBenchmarkSubmission>(first.data) ? first.data : [];
      let total = first.count ?? rows.length;
      let resolvedPage = requestedPage;

      if (first.error && isRangeOutOfBoundsError(first.error)) {
        const probe = await queryRange(0, 0);
        if (probe.error && !isRangeOutOfBoundsError(probe.error)) {
          throw new Error(probe.error.message);
        }
        total = probe.count ?? 0;
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        if (total > 0) {
          const retryFrom = (resolvedPage - 1) * pageSize;
          const retry = await queryRange(retryFrom, retryFrom + pageSize - 1);
          if (retry.error) throw new Error(retry.error.message);
          rows = isRowArray<PublicBenchmarkSubmission>(retry.data) ? retry.data : [];
          if (typeof retry.count === "number") total = retry.count;
        } else {
          rows = [];
        }
      } else if (first.error) {
        throw new Error(first.error.message);
      } else if (total > 0 && from >= total) {
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        const retryFrom = (resolvedPage - 1) * pageSize;
        const retry = await queryRange(retryFrom, retryFrom + pageSize - 1);
        if (retry.error) throw new Error(retry.error.message);
        rows = isRowArray<PublicBenchmarkSubmission>(retry.data) ? retry.data : [];
        if (typeof retry.count === "number") total = retry.count;
      } else if (total === 0) {
        resolvedPage = 1;
      }

      return { items: rows, total, page: resolvedPage, pageSize };
    },
  );
}
