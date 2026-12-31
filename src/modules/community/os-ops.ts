import {
  CATEGORY_SCORE_KEY_RE,
  MAX_CATEGORY_SCORES,
  MAX_CATEGORY_TOTAL,
  OS_OPS_SUITE,
} from "../../../supabase/functions/_shared/contracts/submission-rules.ts";

export { CATEGORY_SCORE_KEY_RE, MAX_CATEGORY_SCORES, MAX_CATEGORY_TOTAL, OS_OPS_SUITE };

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseCategoryScores(raw: unknown): CategoryScoresRecord | null {
  if (!isRecord(raw)) return null;
  const parsed: Array<[string, CategoryScoreRecord]> = [];
  for (const [key, value] of Object.entries(raw)) {
    if (parsed.length >= MAX_CATEGORY_SCORES) break;
    if (!CATEGORY_SCORE_KEY_RE.test(key)) continue;
    if (!isRecord(value)) continue;
    if (!isValidCount(value.passed, 0) || !isValidCount(value.total, 1) || value.passed > value.total) {
      continue;
    }
    const rawRate = value.pass_rate;
    const passRate =
      rawRate === undefined || rawRate === null ? value.passed / value.total : rawRate;
    if (!isValidPassRate(passRate) || !isConsistentPassRate(value.passed, value.total, passRate)) {
      continue;
    }
    parsed.push([key, { passed: value.passed, total: value.total, pass_rate: passRate }]);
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
  if (!isRecord(raw)) return null;
  const entries: Array<[string, CategoryScoreDisplay]> = [];
  for (const [key, value] of Object.entries(raw)) {
    if (entries.length >= MAX_CATEGORY_SCORES) break;
    if (!CATEGORY_SCORE_KEY_RE.test(key) || !isValidPassRate(value)) continue;
    entries.push([key, { passed: null, total: null, passRate: value }]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

export function normalizeCategoryScoresDisplay(
  input: CategoryScoresDisplayMap | CategoryScoresRecord | null | undefined,
): CategoryScoresDisplayMap | null {
  if (!isRecord(input)) return null;
  const entries: Array<[string, CategoryScoreDisplay]> = [];
  for (const [key, value] of Object.entries(input)) {
    if (!CATEGORY_SCORE_KEY_RE.test(key) || !isRecord(value)) continue;
    const rate = isValidPassRate(value.passRate)
      ? value.passRate
      : isValidPassRate(value.pass_rate)
        ? value.pass_rate
        : null;
    if (rate === null) continue;
    const passed = isValidCount(value.passed, 0) ? value.passed : null;
    const total = isValidCount(value.total, 1) ? value.total : null;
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
