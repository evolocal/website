import {
  awaitQueryResult,
  callQueryMethod,
  fail,
  fetchTicketOrError,
  hasQueryMethod,
  hydrateSubmitters,
  ok,
  parseFeedbackTicketRow,
  parsePosInt,
  trimmedStr,
  type FeedbackDbClient,
  type FeedbackHandlerResponse,
} from "./feedback-db.ts";
import type { FeedbackTicketRow } from "./feedback-format.ts";
import { FEEDBACK_CATEGORIES, FEEDBACK_SOURCES, FEEDBACK_STATUSES } from "./feedback-github.ts";

const DEFAULT_FEEDBACK_PAGE_SIZE = 25;
const MAX_FEEDBACK_PAGE_SIZE = 100;

const escapeIlike = (v: string): string => v.replace(/[\\%_]/g, "\\$&");
const quoteFilter = (v: string): string => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function buildFilteredFeedbackQuery(
  db: FeedbackDbClient,
  filters: {
    status: string | null;
    source: string | null;
    category: string | null;
    errorCode: string;
    q: string;
  },
  withCount: boolean,
): unknown {
  let query = withCount
    ? callQueryMethod(db.from("feedback_tickets"), "select", "*", { count: "exact" })
    : callQueryMethod(db.from("feedback_tickets"), "select", "*");
  if (filters.status) query = callQueryMethod(query, "eq", "status", filters.status);
  if (filters.source) query = callQueryMethod(query, "eq", "source", filters.source);
  if (filters.category) query = callQueryMethod(query, "eq", "category", filters.category);
  if (filters.errorCode) {
    query = callQueryMethod(query, "ilike", "error_code", `%${escapeIlike(filters.errorCode)}%`);
  }
  if (filters.q) {
    const pattern = quoteFilter(`%${escapeIlike(filters.q)}%`);
    const clauses = [
      `title.ilike.${pattern}`,
      `description.ilike.${pattern}`,
      `error_code.ilike.${pattern}`,
    ];
    const parsedId = /^#?(\d+)$/.test(filters.q) ? parsePosInt(filters.q.replace(/^#/, "")) : null;
    if (parsedId) clauses.unshift(`id.eq.${parsedId}`);
    query = callQueryMethod(query, "or", clauses.join(","));
  }
  return callQueryMethod(
    callQueryMethod(query, "order", "created_at", { ascending: false }),
    "order",
    "id",
    { ascending: false },
  );
}

function isRangeOutOfBounds(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String(err.code ?? "") : "";
  const message = "message" in err ? String(err.message ?? "") : "";
  return code === "PGRST103" || /range not satisfiable/i.test(message);
}

export async function handleFeedbackList(
  db: FeedbackDbClient,
  payload: Record<string, unknown>,
  githubIssuesConfigured: boolean,
): Promise<FeedbackHandlerResponse> {
  const rawStatus = trimmedStr(payload.status);
  const status = FEEDBACK_STATUSES.has(rawStatus) ? rawStatus : null;
  const rawSource = trimmedStr(payload.source);
  const source = FEEDBACK_SOURCES.has(rawSource) ? rawSource : null;
  const rawCategory = trimmedStr(payload.category);
  const category = FEEDBACK_CATEGORIES.has(rawCategory) ? rawCategory : null;
  const errorCode = trimmedStr(payload.errorCode);
  const q = trimmedStr(payload.q);

  const requestedPage = Math.max(1, parsePosInt(payload.page) ?? 1);
  const pageSize = Math.min(
    Math.max(parsePosInt(payload.pageSize) ?? parsePosInt(payload.limit) ?? DEFAULT_FEEDBACK_PAGE_SIZE, 1),
    MAX_FEEDBACK_PAGE_SIZE,
  );
  const filters = { status, source, category, errorCode, q };

  const ordered = buildFilteredFeedbackQuery(db, filters, true);
  const supportsRange = hasQueryMethod(ordered, "range");
  const from = (requestedPage - 1) * pageSize;

  const [firstRes, countsRes] = await Promise.all([
    awaitQueryResult(
      supportsRange
        ? callQueryMethod(ordered, "range", from, from + pageSize - 1)
        : callQueryMethod(ordered, "limit", pageSize),
    ),
    db.rpc("admin_feedback_counts"),
  ]);
  if (countsRes.error) return fail(countsRes.error.message, 500);

  let itemsRes = firstRes;
  let total =
    typeof firstRes.count === "number"
      ? firstRes.count
      : Array.isArray(firstRes.data)
        ? firstRes.data.length
        : 0;
  let resolvedPage = requestedPage;

  if (itemsRes.error && isRangeOutOfBounds(itemsRes.error) && supportsRange) {
    const countOnly = buildFilteredFeedbackQuery(db, filters, true);
    const probe = await awaitQueryResult(callQueryMethod(countOnly, "range", 0, 0));
    if (probe.error && !isRangeOutOfBounds(probe.error)) {
      return fail(probe.error.message, 500);
    }
    total = typeof probe.count === "number" ? probe.count : 0;
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    resolvedPage = lastPage;
    if (total > 0) {
      const retryFrom = (lastPage - 1) * pageSize;
      itemsRes = await awaitQueryResult(
        callQueryMethod(
          buildFilteredFeedbackQuery(db, filters, true),
          "range",
          retryFrom,
          retryFrom + pageSize - 1,
        ),
      );
    } else {
      itemsRes = { data: [], error: null, count: 0 };
    }
  } else if (itemsRes.error) {
    return fail(itemsRes.error.message, 500);
  } else if (supportsRange && total > 0 && from >= total) {
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    resolvedPage = lastPage;
    const retryFrom = (lastPage - 1) * pageSize;
    itemsRes = await awaitQueryResult(
      callQueryMethod(
        buildFilteredFeedbackQuery(db, filters, true),
        "range",
        retryFrom,
        retryFrom + pageSize - 1,
      ),
    );
    if (itemsRes.error) return fail(itemsRes.error.message, 500);
    if (typeof itemsRes.count === "number") total = itemsRes.count;
  } else if (total === 0) {
    resolvedPage = 1;
  }

  const rawRows = Array.isArray(itemsRes.data) ? itemsRes.data : [];
  const rows: FeedbackTicketRow[] = [];
  for (const item of rawRows) {
    const parsedRow = parseFeedbackTicketRow(item);
    if (parsedRow) rows.push(parsedRow);
  }
  const items = await hydrateSubmitters(db, rows);
  const counts = countsRes.data ?? { open: 0, investigating: 0, resolved: 0, closed: 0 };
  return ok({
    items,
    total,
    page: resolvedPage,
    pageSize,
    counts,
    githubIssuesConfigured,
  });
}

export async function handleFeedbackGet(
  db: FeedbackDbClient,
  payload: Record<string, unknown>,
): Promise<FeedbackHandlerResponse> {
  const id = parsePosInt(payload.id);
  if (!id) return fail("无效的反馈 ID", 400);
  const loaded = await fetchTicketOrError(db, id);
  if ("response" in loaded) return loaded.response;
  const [ticket] = await hydrateSubmitters(db, [loaded.row]);
  return ok({ ticket });
}
