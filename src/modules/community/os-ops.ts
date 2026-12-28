import { OS_OPS_SUITE } from "@/modules/community/suites";

export { OS_OPS_SUITE };

export const CATEGORY_SCORE_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
export const MAX_CATEGORY_SCORES = 16;
export const MAX_CATEGORY_TOTAL = 100_000;

export const OS_OPS_PLATFORMS = [
  { key: "os_windows", label: "Windows", shortLabel: "Win" },
  { key: "os_linux", label: "Linux", shortLabel: "Linux" },
  { key: "os_macos", label: "macOS", shortLabel: "macOS" },
] as const;

export type OsOpsKey = (typeof OS_OPS_PLATFORMS)[number]["key"];

export const OS_OPS_KEYS: readonly OsOpsKey[] = OS_OPS_PLATFORMS.map((platform) => platform.key);

export interface CategoryScoreRecord {
  passed: number;
  total: number;
  pass_rate: number;
}

export type CategoryScoresRecord = Record<string, CategoryScoreRecord>;

export interface CategoryScoreDisplay {
  passed: number | null;
  total: number | null;
  passRate: number;
}

export type CategoryScoresDisplayMap = Partial<Record<string, CategoryScoreDisplay>>;

function isValidPassRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isValidCount(value: unknown, min: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= MAX_CATEGORY_TOTAL
  );
}

const PASS_RATE_TOLERANCE = 1e-4 + 1e-12;

function isConsistentPassRate(passed: number, total: number, passRate: number): boolean {
  return passed <= total && Math.abs(passRate - passed / total) <= PASS_RATE_TOLERANCE;
}

export function parseCategoryScores(raw: unknown): CategoryScoresRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const parsed: Array<[string, CategoryScoreRecord]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (parsed.length >= MAX_CATEGORY_SCORES) break;
    if (!CATEGORY_SCORE_KEY_RE.test(key)) continue;
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const item = value as Record<string, unknown>;
    if (!isValidCount(item.passed, 0) || !isValidCount(item.total, 1) || item.passed > item.total) {
      continue;
    }
    const rawRate = item.pass_rate;
    const passRate =
      rawRate === undefined || rawRate === null ? item.passed / item.total : rawRate;
    if (!isValidPassRate(passRate) || !isConsistentPassRate(item.passed, item.total, passRate)) {
      continue;
    }
    parsed.push([key, { passed: item.passed, total: item.total, pass_rate: passRate }]);
  }
  return parsed.length > 0 ? Object.fromEntries(parsed) : null;
}

export function toCategoryScoresDisplay(
  scores: CategoryScoresRecord | null | undefined,
): CategoryScoresDisplayMap | null {
  if (!scores) return null;
  const entries: Array<[string, CategoryScoreDisplay]> = [];
  for (const [key, item] of Object.entries(scores)) {
    if (!CATEGORY_SCORE_KEY_RE.test(key)) continue;
    if (!item || !isValidPassRate(item.pass_rate)) continue;
    const hasConsistentCounts =
      isValidCount(item.passed, 0) &&
      isValidCount(item.total, 1) &&
      isConsistentPassRate(item.passed, item.total, item.pass_rate);
    entries.push([
      key,
      {
        passed: hasConsistentCounts ? item.passed : null,
        total: hasConsistentCounts ? item.total : null,
        passRate: item.pass_rate,
      },
    ]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

export function parseMedianCategoryPassRates(raw: unknown): CategoryScoresDisplayMap | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries: Array<[string, CategoryScoreDisplay]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (entries.length >= MAX_CATEGORY_SCORES) break;
    if (!CATEGORY_SCORE_KEY_RE.test(key) || !isValidPassRate(value)) continue;
    entries.push([key, { passed: null, total: null, passRate: value }]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

interface RawCategoryScoreCounts {
  passed?: unknown;
  total?: unknown;
}

interface RawCategoryScoreRates {
  passRate?: unknown;
  pass_rate?: unknown;
}


export function normalizeCategoryScoresDisplay(
  input: CategoryScoresDisplayMap | CategoryScoresRecord | null | undefined,
): CategoryScoresDisplayMap | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const entries: Array<[string, CategoryScoreDisplay]> = [];
  for (const [key, value] of Object.entries(input)) {
    if (!CATEGORY_SCORE_KEY_RE.test(key) || !value || typeof value !== "object") continue;
    const item = value as RawCategoryScoreCounts & RawCategoryScoreRates;
    const rate = isValidPassRate(item.passRate)
      ? item.passRate
      : isValidPassRate(item.pass_rate)
        ? item.pass_rate
        : null;
    if (rate === null) continue;
    const passed = isValidCount(item.passed, 0) ? item.passed : null;
    const total = isValidCount(item.total, 1) ? item.total : null;
    const hasConsistentCounts =
      passed !== null && total !== null && isConsistentPassRate(passed, total, rate);
    entries.push([
      key,
      {
        passed: hasConsistentCounts ? passed : null,
        total: hasConsistentCounts ? total : null,
        passRate: rate,
      },
    ]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

export function hasOsOpsScores(
  scores: CategoryScoresDisplayMap | CategoryScoresRecord | null | undefined,
): boolean {
  const normalized = normalizeCategoryScoresDisplay(scores);
  if (!normalized) return false;
  return OS_OPS_KEYS.some((key) => normalized[key] !== undefined);
}

export function osOpsPassRate(
  scores: CategoryScoresDisplayMap | null | undefined,
  key: OsOpsKey,
): number | null {
  const rate = scores?.[key]?.passRate;
  return isValidPassRate(rate) ? rate : null;
}

export function isOsOpsSortKey(key: string): key is OsOpsKey {
  return key === "os_windows" || key === "os_linux" || key === "os_macos";
}
