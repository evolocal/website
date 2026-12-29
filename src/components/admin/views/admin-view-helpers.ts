import { AdminApiError } from "@/modules/admin/client-api";
import type { TriageMeta } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { parseStrictPositiveInt } from "@/modules/content/filters";

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isTriageVerdict(value: unknown): value is NonNullable<TriageMeta["verdict"]> {
  return value === "approve" || value === "maybe" || value === "reject";
}

export function extractTriage(raw: Record<string, unknown> | null | undefined): TriageMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const triage = raw.triage;
  if (!triage || typeof triage !== "object" || Array.isArray(triage)) return null;
  const result: TriageMeta = {};
  if ("verdict" in triage && isTriageVerdict(triage.verdict)) result.verdict = triage.verdict;
  if ("reason" in triage && typeof triage.reason === "string") result.reason = triage.reason;
  if ("model" in triage && typeof triage.model === "string") result.model = triage.model;
  if ("at" in triage && typeof triage.at === "string") result.at = triage.at;
  return result;
}

export function extractMatchedTerms(raw: Record<string, unknown> | null | undefined): string[] {
  if (!raw || typeof raw !== "object") return [];
  const terms = raw.matchedTerms;
  return Array.isArray(terms) ? terms.filter((t): t is string => typeof t === "string") : [];
}

export function errorToActionState(err: unknown, fallback = "操作失败"): ActionState {
  if (err instanceof AdminApiError) {
    return {
      ok: false,
      error: err.message,
      fieldErrors: err.fieldErrors,
    };
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : fallback,
  };
}

export function errorMessageOf(err: unknown, fallback = "加载失败"): string {
  if (err instanceof AdminApiError) return err.message;
  return err instanceof Error ? err.message : fallback;
}

export function okActionState(message: string): ActionState {
  return { ok: true, error: null, message };
}

export function formatDurationSeconds(startIso: string, endIso: string | null): string {
  if (!endIso) return "运行中";
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

export function parseAdminPage(raw: string | null): number {
  return parseStrictPositiveInt(raw, 10_000) ?? 1;
}

export function parseAdminPageSize(raw: string | null): number {
  const parsed = parseStrictPositiveInt(raw, 100);
  if (parsed === undefined) return DEFAULT_LIST_PAGE_SIZE;
  return ALLOWED_PAGE_SIZES.some((size) => size === parsed) ? parsed : DEFAULT_LIST_PAGE_SIZE;
}

export function buildAdminQueryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    if (key === "page" && Number(value) <= 1) continue;
    if (key === "pageSize" && Number(value) === DEFAULT_LIST_PAGE_SIZE) continue;
    search.set(key, String(value));
  }
  return search.toString();
}

export function buildAdminListUrl(
  basePath: string,
  params: Record<string, string | number | undefined>,
): string {
  const qs = buildAdminQueryString(params);
  return qs ? `${basePath}?${qs}` : basePath;
}

export type AdminReturnSection = "queue" | "tools";

const RETURN_STORAGE_PREFIX = "evolocal:admin-return:v1:";
const RETURN_ALLOWED_KEYS: Record<AdminReturnSection, readonly string[]> = {
  queue: ["status", "page", "pageSize", "source", "type", "q"],
  tools: ["page", "pageSize", "category", "q"],
};
const returnQueryMemory = new Map<AdminReturnSection, string>();

export function sanitizeAdminReturnQuery(
  section: AdminReturnSection,
  raw: string | null | undefined,
): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/^\?/, "");
  if (!cleaned) return "";
  const allowed = new Set(RETURN_ALLOWED_KEYS[section]);
  const incoming = new URLSearchParams(cleaned);
  const next = new URLSearchParams();
  for (const [key, value] of incoming.entries()) {
    if (allowed.has(key) && value !== "") {
      next.set(key, value);
    }
  }
  return next.toString();
}

export function saveAdminReturnQuery(section: AdminReturnSection, queryString: string): void {
  const safe = sanitizeAdminReturnQuery(section, queryString);
  returnQueryMemory.set(section, safe);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${RETURN_STORAGE_PREFIX}${section}`, safe);
  } catch {
    return;
  }
}

export function readAdminReturnQuery(section: AdminReturnSection): string {
  const cached = returnQueryMemory.get(section);
  if (cached !== undefined) return cached;
  if (typeof window === "undefined") return "";
  try {
    const raw = window.sessionStorage.getItem(`${RETURN_STORAGE_PREFIX}${section}`);
    const safe = sanitizeAdminReturnQuery(section, raw);
    returnQueryMemory.set(section, safe);
    return safe;
  } catch {
    return "";
  }
}

export function resolveAdminReturnHref(
  section: AdminReturnSection,
  basePath: string,
  returnParam: string | null | undefined,
  fallbackQuery?: string,
): string {
  const fromParam = sanitizeAdminReturnQuery(section, returnParam);
  if (fromParam) return `${basePath}?${fromParam}`;
  if (returnParam === "") return basePath;
  const stored = readAdminReturnQuery(section);
  if (stored) return `${basePath}?${stored}`;
  const fallback = sanitizeAdminReturnQuery(section, fallbackQuery);
  return fallback ? `${basePath}?${fallback}` : basePath;
}
