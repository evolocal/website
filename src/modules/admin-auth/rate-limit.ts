export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES = 8;
export const MAX_TRACKED_KEYS = 5_000;

interface FailureRecord {
  count: number;
  resetAt: number;
}

const failures = new Map<string, FailureRecord>();

function evictForNewKey(now: number): void {
  if (failures.size < MAX_TRACKED_KEYS) return;
  for (const [key, record] of failures) {
    if (record.resetAt <= now) failures.delete(key);
  }
  if (failures.size < MAX_TRACKED_KEYS) return;

  // Prefer evicting the oldest lowest-count unlocked key so filler floods cannot displace lockouts.
  let victimKey: string | undefined;
  let victimCount = Infinity;
  for (const [key, record] of failures) {
    if (record.count < MAX_FAILURES && record.count < victimCount) {
      victimKey = key;
      victimCount = record.count;
      if (victimCount === 1) break;
    }
  }
  if (victimKey !== undefined) {
    failures.delete(victimKey);
    return;
  }

  // All tracked keys are actively locked: evict only the entry closest to expiring.
  let earliestResetAt = Infinity;
  for (const [key, record] of failures) {
    if (record.resetAt < earliestResetAt) {
      earliestResetAt = record.resetAt;
      victimKey = key;
    }
  }
  if (victimKey !== undefined) failures.delete(victimKey);
}

export function isLocked(key: string, now = Date.now()): boolean {
  const record = failures.get(key);
  if (!record) return false;
  if (record.resetAt <= now) {
    failures.delete(key);
    return false;
  }
  if (record.count >= MAX_FAILURES) {
    failures.delete(key);
    failures.set(key, record);
    return true;
  }
  return false;
}

export function recordFailure(key: string, now = Date.now()): void {
  const existing = failures.get(key);
  if (existing) {
    failures.delete(key);
    if (existing.resetAt <= now) {
      failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
    } else {
      failures.set(key, { count: existing.count + 1, resetAt: existing.resetAt });
    }
    return;
  }

  evictForNewKey(now);
  failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
}

export function resetFailures(key: string): void {
  failures.delete(key);
}
