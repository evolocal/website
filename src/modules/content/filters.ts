import { z } from "zod";

import {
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

const pageField = z.coerce.number().int().min(1).max(200).catch(1);

export const toolFiltersSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  category: z.enum(TOOL_CATEGORY_IDS).optional().catch(undefined),
  platform: z.enum(PLATFORMS).optional().catch(undefined),
  pricing: z.enum(PRICING_MODELS).optional().catch(undefined),
  hardware: z.enum(HARDWARE_TIERS).optional().catch(undefined),
  open: z.enum(["true", "false"]).optional().catch(undefined),
  sort: z.enum(TOOL_SORTS).catch("recommended"),
  page: pageField,
});

export const feedFiltersSchema = z.object({
  source: z.coerce.number().int().min(1).optional().catch(undefined),
  type: z.enum(FEED_ITEM_TYPES).optional().catch(undefined),
  sort: z.enum(FEED_SORTS).catch("latest"),
  page: pageField,
});

export const searchFiltersSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  page: pageField,
});

export type ToolFilters = z.infer<typeof toolFiltersSchema>;
export type FeedFilters = z.infer<typeof feedFiltersSchema>;
export type SearchFilters = z.infer<typeof searchFiltersSchema>;

function toRecord(searchParams: SearchParams): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(searchParams).map(([key, value]) => [key, single(value)]));
}

export const parseToolFilters = (searchParams: SearchParams): ToolFilters => toolFiltersSchema.parse(toRecord(searchParams));
export const parseFeedFilters = (searchParams: SearchParams): FeedFilters => feedFiltersSchema.parse(toRecord(searchParams));
export const parseSearchFilters = (searchParams: SearchParams): SearchFilters => searchFiltersSchema.parse(toRecord(searchParams));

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
    page: filters.page > 1 ? filters.page : undefined,
  };
}

export function feedFiltersToParams(filters: FeedFilters): Params {
  return {
    source: filters.source,
    type: filters.type,
    sort: filters.sort === "latest" ? undefined : filters.sort,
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
  const next: Params = { ...params, page: undefined };
  if (params[key] === value) delete next[key];
  else next[key] = value;
  return next;
}

const FULL_PAGE_LIMIT = 7;

export function pagination(currentPage: number, totalPages: number): Array<number | "gap"> {
  if (totalPages <= 1) return [];
  if (totalPages <= FULL_PAGE_LIMIT) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const pages = new Set<number>([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  const sorted = [...pages].filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const result: Array<number | "gap"> = [];
  sorted.forEach((page, index) => {
    const prev = sorted[index - 1];
    if (prev !== undefined && page - prev > 1) result.push("gap");
    result.push(page);
  });
  return result;
}

export const totalPages = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize));
