import type { TabDotTone } from "@/components/ui/tab-bar";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_SOURCES,
  FEEDBACK_STATUSES,
  type FeedbackCategory,
  type FeedbackSource,
  type FeedbackStatus,
} from "@/modules/community/feedback-contracts";
import { parseStrictPositiveInt } from "@/modules/content/filters";

import {
  buildAdminListUrl,
  parseAdminPage,
  parseAdminPageSize,
} from "./admin-view-helpers";

export type FeedbackStatusTab = "all" | FeedbackStatus;

export const FEEDBACK_STATUS_DOT_TONE: Record<FeedbackStatus, TabDotTone> = {
  open: "amber",
  investigating: "seal",
  resolved: "ink",
  closed: "muted",
};

export function parseFeedbackStatusTab(raw: string | null): FeedbackStatusTab {
  return FEEDBACK_STATUSES.find((item) => item === raw) ?? "all";
}

export function parseFeedbackSource(raw: string | null): FeedbackSource | "" {
  return FEEDBACK_SOURCES.find((item) => item === raw) ?? "";
}

export function parseFeedbackCategory(raw: string | null): FeedbackCategory | "" {
  return FEEDBACK_CATEGORIES.find((item) => item === raw) ?? "";
}

export function parseFeedbackUrlState(searchParams: {
  get: (key: string) => string | null;
}): FeedbackUrlState {
  const rawId = parseStrictPositiveInt(searchParams.get("id"));
  const rawQ = searchParams.get("q");
  return {
    status: parseFeedbackStatusTab(searchParams.get("status")),
    source: parseFeedbackSource(searchParams.get("source")),
    category: parseFeedbackCategory(searchParams.get("category")),
    q: typeof rawQ === "string" ? rawQ : "",
    page: parseAdminPage(searchParams.get("page")),
    pageSize: parseAdminPageSize(searchParams.get("pageSize")),
    id: rawId === undefined ? null : rawId,
  };
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
    return true;
  }
  return Boolean(
    target.closest('[role="menu"], [role="menuitem"], [role="tablist"], [aria-haspopup="menu"]'),
  );
}

interface FeedbackUrlFilterState {
  status: FeedbackStatusTab;
  source: FeedbackSource | "";
  category: FeedbackCategory | "";
}

interface FeedbackUrlPageState {
  q: string;
  page: number;
  pageSize: number;
  id: number | null;
}

export type FeedbackUrlState = FeedbackUrlFilterState & FeedbackUrlPageState;

interface FeedbackNavigationFilterPatch {
  status?: FeedbackStatusTab;
  source?: FeedbackSource | "";
  category?: FeedbackCategory | "";
}

interface FeedbackNavigationQueryPatch {
  q?: string;
  page?: number;
  pageSize?: number;
}

interface FeedbackNavigationSelectionPatch {
  id?: number | null;
}

export type FeedbackNavigationTarget = FeedbackNavigationFilterPatch &
  FeedbackNavigationQueryPatch &
  FeedbackNavigationSelectionPatch;

export function buildFeedbackUrl(
  base: FeedbackUrlState,
  patch: FeedbackNavigationTarget,
): string {
  const s = patch.status ?? base.status;
  const src = patch.source ?? base.source;
  const cat = patch.category ?? base.category;
  const q = (patch.q ?? base.q).trim();
  const targetPage = patch.page ?? base.page;
  const targetPageSize = patch.pageSize ?? base.pageSize;
  const targetId = patch.id === undefined ? base.id : patch.id;
  return buildAdminListUrl("/admin/feedback", {
    status: s === "all" ? undefined : s,
    source: src || undefined,
    category: cat || undefined,
    q: q || undefined,
    page: targetPage,
    pageSize: targetPageSize,
    id: targetId === null ? undefined : targetId,
  });
}
