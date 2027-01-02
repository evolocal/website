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
  type FeedItemType,
  type HardwareTier,
  type Platform,
  type PricingModel,
  type ToolCategoryId,
} from "./contracts";

export type SearchParams = Record<string, string | string[] | undefined>;
export type ToolSort = (typeof TOOL_SORTS)[number];
export type FeedSort = (typeof FEED_SORTS)[number];

const OPEN_VALUES = ["true", "false"] as const;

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

function parseOptionalPageSize(value: unknown): number | undefined {
  const parsed = parseStrictPositiveInt(value, 100);
  if (parsed === undefined) return undefined;
  return ALLOWED_PAGE_SIZES.some((size) => size === parsed) ? parsed : undefined;
}

function parseTrimmedQuery(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : "";
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" ? allowed.find((item) => item === value) : undefined;
}

interface ToolTaxonomyFilters {
  category?: ToolCategoryId;
  platform?: Platform;
  pricing?: PricingModel;
}

interface ToolCapabilityFilters {
  hardware?: HardwareTier;
  open?: "true" | "false";
  pageSize?: number;
}

export interface ToolFilters extends ToolTaxonomyFilters, ToolCapabilityFilters {
  q: string;
  sort: ToolSort;
  page: number;
}

interface FeedScopeFilters {
  source?: number;
  type?: FeedItemType;
}

interface FeedPagingFilters {
  pageSize?: number;
  before?: number;
}

export interface FeedFilters extends FeedScopeFilters, FeedPagingFilters {
  sort: FeedSort;
  page: number;
}

export interface SearchFilters {
  q: string;
  page: number;
}

export function parseToolFilters(searchParams: SearchParams): ToolFilters {
  return {
    q: parseTrimmedQuery(single(searchParams.q), 120),
    category: parseEnum(single(searchParams.category), TOOL_CATEGORY_IDS),
    platform: parseEnum(single(searchParams.platform), PLATFORMS),
    pricing: parseEnum(single(searchParams.pricing), PRICING_MODELS),
    hardware: parseEnum(single(searchParams.hardware), HARDWARE_TIERS),
    open: parseEnum(single(searchParams.open), OPEN_VALUES),
    sort: parseEnum(single(searchParams.sort), TOOL_SORTS) ?? "recommended",
    page: parseStrictPositiveInt(single(searchParams.page), 10_000) ?? 1,
    pageSize: parseOptionalPageSize(single(searchParams.pageSize)),
  };
}

export function parseFeedFilters(searchParams: SearchParams): FeedFilters {
  return {
    source: parsePositiveId(single(searchParams.source)),
    type: parseEnum(single(searchParams.type), FEED_ITEM_TYPES),
    sort: parseEnum(single(searchParams.sort), FEED_SORTS) ?? "latest",
    page: parseStrictPositiveInt(single(searchParams.page), 10_000) ?? 1,
    pageSize: parseOptionalPageSize(single(searchParams.pageSize)),
    before: parsePositiveId(single(searchParams.before)),
  };
}

export function parseSearchFilters(searchParams: SearchParams): SearchFilters {
  return {
    q: parseTrimmedQuery(single(searchParams.q), 120),
    page: parseStrictPositiveInt(single(searchParams.page), 10_000) ?? 1,
  };
}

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
