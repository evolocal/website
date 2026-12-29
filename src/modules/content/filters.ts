import { z } from "zod";

import {
  ALLOWED_PAGE_SIZES,
  DEFAULT_LIST_PAGE_SIZE,
  FEED_ITEM_TYPES,
  FEED_SORTS,
  HARDWARE_TIERS,
  PLATFORMS,
  PRICING_MODELS,
  TOOL_CATEGORY_IDS,
  TOOL_SORTS,
} from "./contracts";

export type SearchParams = Record<string, string | string[] | undefined>;

const single = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parsePositiveId(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) return undefined;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : undefined;
  }
  return undefined;
}

export function parseStrictPositiveInt(value: unknown, max = 10_000): number | undefined {
  const parsed = parsePositiveId(value);
  return parsed === undefined ? undefined : Math.min(parsed, max);
}

const pageField = z
  .unknown()
  .optional()
  .transform((value) => parseStrictPositiveInt(value, 10_000) ?? 1);

const optionalPageSizeField = z
  .unknown()
  .optional()
  .transform((value): number | undefined => {
    const parsed = parseStrictPositiveInt(value, 100);
    if (parsed === undefined) return undefined;
    return ALLOWED_PAGE_SIZES.some((size) => size === parsed) ? parsed : undefined;
  });

const optionalBeforeIdField = z
  .unknown()
  .optional()
  .transform((value) => parsePositiveId(value));

export const toolFiltersSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  category: z.enum(TOOL_CATEGORY_IDS).optional().catch(undefined),
  platform: z.enum(PLATFORMS).optional().catch(undefined),
  pricing: z.enum(PRICING_MODELS).optional().catch(undefined),
  hardware: z.enum(HARDWARE_TIERS).optional().catch(undefined),
  open: z.enum(["true", "false"]).optional().catch(undefined),
  sort: z.enum(TOOL_SORTS).catch("recommended"),
  page: pageField,
  pageSize: optionalPageSizeField.optional(),
});

export const feedFiltersSchema = z.object({
  source: z
    .unknown()
    .optional()
    .transform((value) => parsePositiveId(value))
    .optional(),
  type: z.enum(FEED_ITEM_TYPES).optional().catch(undefined),
  sort: z.enum(FEED_SORTS).catch("latest"),
  page: pageField,
  pageSize: optionalPageSizeField.optional(),
  before: optionalBeforeIdField.optional(),
});

export const searchFiltersSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  page: pageField,
});

export type ToolFilters = z.infer<typeof toolFiltersSchema>;
export type FeedFilters = z.infer<typeof feedFiltersSchema>;
export type SearchFilters = z.infer<typeof searchFiltersSchema>;

function toRecord(searchParams: SearchParams): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(searchParams).map(([key, value]) => [key, single(value)]),
  );
}

export const parseToolFilters = (searchParams: SearchParams): ToolFilters =>
  toolFiltersSchema.parse(toRecord(searchParams));
export const parseFeedFilters = (searchParams: SearchParams): FeedFilters =>
  feedFiltersSchema.parse(toRecord(searchParams));
export const parseSearchFilters = (searchParams: SearchParams): SearchFilters =>
  searchFiltersSchema.parse(toRecord(searchParams));

export type Params = Record<string, string | number | undefined>;

export function toolFiltersToParams(filters: ToolFilters): Params {
  return {
    q: filters.q || undefined,
    category: filters.category,
    platform: filters.platform,
    pricing: filters.pricing,
    hardware: filters.hardware,
    open: filters.open,
    sort: filters.sort === "recommended" ? undefined : filters.sort,
    pageSize:
      filters.pageSize && filters.pageSize !== DEFAULT_LIST_PAGE_SIZE
        ? filters.pageSize
        : undefined,
    page: filters.page > 1 ? filters.page : undefined,
  };
}

export function feedFiltersToParams(filters: FeedFilters): Params {
  return {
    source: filters.source,
    type: filters.type,
    sort: filters.sort === "latest" ? undefined : filters.sort,
    pageSize:
      filters.pageSize && filters.pageSize !== DEFAULT_LIST_PAGE_SIZE
        ? filters.pageSize
        : undefined,
    before: filters.before,
    page: filters.page > 1 ? filters.page : undefined,
  };
}

export function buildHref(path: string, params: Params): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export function toggleParam(params: Params, key: string, value: string): Params {
  const next: Params = { ...params, page: undefined, before: undefined };
  if (params[key] === value) delete next[key];
  else next[key] = value;
  return next;
}

export const totalPages = (total: number, pageSize: number) =>
  Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, pageSize)));

export function clampPage(page: number, total: number, pageSize: number): number {
  const normalized = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1;
  return Math.min(normalized, totalPages(total, pageSize));
}

export function pageRange(
  page: number,
  pageSize: number,
  total: number,
): { start: number; end: number; total: number; page: number; totalPages: number } {
  const pages = totalPages(total, pageSize);
  const clamped = clampPage(page, total, pageSize);
  if (total <= 0) {
    return { start: 0, end: 0, total: 0, page: 1, totalPages: 1 };
  }
  const start = (clamped - 1) * pageSize + 1;
  const end = Math.min(total, clamped * pageSize);
  return { start, end, total, page: clamped, totalPages: pages };
}

const FULL_PAGE_LIMIT = 7;

export function pagination(currentPage: number, totalPageCount: number): Array<number | "gap"> {
  if (totalPageCount <= 1) return [];
  if (totalPageCount <= FULL_PAGE_LIMIT) {
    return Array.from({ length: totalPageCount }, (_, index) => index + 1);
  }
  const safePage = Math.min(Math.max(1, Math.trunc(currentPage)), totalPageCount);
  if (safePage <= 4) {
    return [1, 2, 3, 4, 5, "gap", totalPageCount];
  }
  if (safePage >= totalPageCount - 3) {
    return [
      1,
      "gap",
      totalPageCount - 4,
      totalPageCount - 3,
      totalPageCount - 2,
      totalPageCount - 1,
      totalPageCount,
    ];
  }
  return [1, "gap", safePage - 1, safePage, safePage + 1, "gap", totalPageCount];
}

const COMPACT_PAGE_LIMIT = 5;

export function compactPagination(
  currentPage: number,
  totalPageCount: number,
): Array<number | "gap"> {
  if (totalPageCount <= 1) return [];
  if (totalPageCount <= COMPACT_PAGE_LIMIT) {
    return Array.from({ length: totalPageCount }, (_, index) => index + 1);
  }
  const safePage = Math.min(Math.max(1, Math.trunc(currentPage)), totalPageCount);
  if (safePage <= 2) {
    return [1, 2, 3, "gap", totalPageCount];
  }
  if (safePage >= totalPageCount - 1) {
    return [1, "gap", totalPageCount - 2, totalPageCount - 1, totalPageCount];
  }
  return [1, "gap", safePage, "gap", totalPageCount];
}
