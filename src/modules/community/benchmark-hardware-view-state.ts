import type { HardwareProfileSummary } from "@/modules/community/benchmark-entities";
import {
  HARDWARE_VENDORS,
  matchesHardwareBudgetBucket,
  MEMORY_BUCKETS,
  type HardwareMemoryBucket,
  type HardwareVendor,
} from "@/modules/community/benchmark-hardware-taxonomy";
import type { SortDir } from "@/modules/community/benchmark-rows";
import { SCORED_TRACK_SLUGS, type ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { parseStrictPositiveInt } from "@/modules/content/filters";

export const HARDWARE_SORT_KEYS = ["pass_rate", "speed", "memory", "date"] as const;
export type HardwareSortKey = (typeof HARDWARE_SORT_KEYS)[number];

export interface HardwareViewState {
  vendor: HardwareVendor | "all";
  mem: HardwareMemoryBucket;
  query: string;
  hw: string | null;
  track: ScoredTrackSlug | "all";
  sort: HardwareSortKey;
  dir: SortDir;
  page: number;
  pageSize: number;
  runKey: string | null;
}

export const DEFAULT_HW_STATE: HardwareViewState = {
  vendor: "all",
  mem: "all",
  query: "",
  hw: null,
  track: "all",
  sort: "pass_rate",
  dir: "desc",
  page: 1,
  pageSize: DEFAULT_LIST_PAGE_SIZE,
  runKey: null,
};

export function parseHardwareViewState(queryString: string): HardwareViewState {
  const params = new URLSearchParams(queryString);
  const rawVendor = params.get("vendor")?.trim().toLowerCase() ?? "";
  const vendor: HardwareVendor | "all" =
    HARDWARE_VENDORS.find((v) => v === rawVendor) ?? "all";
  const rawMem = params.get("mem")?.trim().toLowerCase() ?? "";
  const mem: HardwareMemoryBucket = MEMORY_BUCKETS.find((b) => b === rawMem) ?? "all";
  const query = params.get("q") ?? "";
  const rawHw = params.get("hw")?.trim().toLowerCase() ?? "";
  const rawTrack = params.get("track")?.trim().toLowerCase() ?? "";
  const track: ScoredTrackSlug | "all" =
    SCORED_TRACK_SLUGS.find((s) => s === rawTrack) ?? "all";
  const rawSort = params.get("sort")?.trim().toLowerCase() ?? "";
  const sort: HardwareSortKey =
    HARDWARE_SORT_KEYS.find((k) => k === rawSort) ?? "pass_rate";
  const rawDir = params.get("dir")?.trim().toLowerCase();
  const dir: SortDir = rawDir === "asc" || rawDir === "desc" ? rawDir : "desc";
  const page = parseStrictPositiveInt(params.get("page")) ?? 1;
  const rawPageSize = parseStrictPositiveInt(params.get("pageSize"), 100);
  const pageSize =
    rawPageSize !== undefined && ALLOWED_PAGE_SIZES.some((s) => s === rawPageSize)
      ? rawPageSize
      : DEFAULT_LIST_PAGE_SIZE;
  const rawRun = params.get("run")?.trim() ?? "";

  return {
    vendor,
    mem,
    query,
    hw: rawHw || null,
    track,
    sort,
    dir,
    page,
    pageSize,
    runKey: rawRun || null,
  };
}

export function serializeHardwareViewState(state: HardwareViewState): string {
  const params = new URLSearchParams();
  if (state.vendor !== "all") params.set("vendor", state.vendor);
  if (state.mem !== "all") params.set("mem", state.mem);
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.hw) params.set("hw", state.hw);
  if (state.track !== "all") params.set("track", state.track);
  if (state.sort !== "pass_rate") params.set("sort", state.sort);
  if (state.dir !== "desc") params.set("dir", state.dir);
  if (state.pageSize !== DEFAULT_LIST_PAGE_SIZE) params.set("pageSize", String(state.pageSize));
  if (state.page > 1) params.set("page", String(state.page));
  if (state.runKey) params.set("run", state.runKey);
  return params.toString();
}

export function hasActiveHardwareFilters(
  state: Pick<HardwareViewState, "vendor" | "mem" | "query">,
): boolean {
  return state.vendor !== "all" || state.mem !== "all" || state.query.trim() !== "";
}

export function filterHardwareProfiles(
  profiles: readonly HardwareProfileSummary[],
  filters: Pick<HardwareViewState, "vendor" | "mem" | "query">,
): HardwareProfileSummary[] {
  const tokens = filters.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return profiles.filter((profile) => {
    if (filters.vendor !== "all" && profile.classified.vendor !== filters.vendor) {
      return false;
    }
    if (!matchesHardwareBudgetBucket(profile.classified.budgetGb, filters.mem)) {
      return false;
    }
    if (tokens.length === 0) return true;
    const haystack = [
      profile.label,
      profile.key,
      profile.classified.chipFamily,
      profile.classified.vendor,
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
