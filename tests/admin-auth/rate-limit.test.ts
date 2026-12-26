import { afterEach, describe, expect, it } from "vitest";

import {
  isLocked,
  MAX_FAILURES,
  MAX_TRACKED_KEYS,
  recordFailure,
  resetFailures,
  WINDOW_MS,
} from "@/modules/admin-auth/rate-limit";

describe("admin-auth rate-limit", () => {
  const touchedKeys = new Set<string>();
  const track = (key: string) => {
    touchedKeys.add(key);
    return key;
  };

  afterEach(() => {
    for (const key of touchedKeys) resetFailures(key);
    touchedKeys.clear();
  });

  it("locks after MAX_FAILURES within the window and clears after expiry or reset", () => {
    const t0 = 1_700_000_000_000;
    const key = track("admin@evolocal.ai");

    for (let i = 0; i < MAX_FAILURES - 1; i++) {
      recordFailure(key, t0);
      expect(isLocked(key, t0)).toBe(false);
    }
    recordFailure(key, t0);
    expect(isLocked(key, t0)).toBe(true);
    expect(isLocked(key, t0 + WINDOW_MS - 1)).toBe(true);
    expect(isLocked(key, t0 + WINDOW_MS)).toBe(false);

    for (let i = 0; i < MAX_FAILURES; i++) recordFailure(key, t0 + WINDOW_MS);
    expect(isLocked(key, t0 + WINDOW_MS)).toBe(true);
    resetFailures(key);
    expect(isLocked(key, t0 + WINDOW_MS)).toBe(false);
  });

  it("retains active brute-force lockouts under a filler flood exceeding MAX_TRACKED_KEYS", () => {
    const now = 1_700_000_000_000;
    const victim = track("victim@evolocal.ai");

    for (let i = 0; i < MAX_FAILURES; i++) recordFailure(victim, now);
    expect(isLocked(victim, now)).toBe(true);

    for (let i = 0; i < MAX_TRACKED_KEYS + 250; i++) {
      recordFailure(track(`filler-${i}@attacker.test`), now);
    }

    expect(isLocked(victim, now)).toBe(true);
  });

  it("refreshes recency without evicting another entry when recording a failure for an already-tracked key at capacity", () => {
    const now = 1_700_000_000_000;
    const lockedFirst = track("locked-first@evolocal.ai");

    for (let i = 0; i < MAX_FAILURES; i++) recordFailure(lockedFirst, now);
    for (let i = 0; i < MAX_TRACKED_KEYS - 1; i++) {
      recordFailure(track(`pad-${i}@attacker.test`), now);
    }
    expect(isLocked(lockedFirst, now)).toBe(true);

    // Table is at exact capacity; updating an existing key must not evict lockedFirst.
    recordFailure("pad-0@attacker.test", now);
    expect(isLocked(lockedFirst, now)).toBe(true);
  });

  it("preserves in-progress brute-force counters over single-shot filler keys and prunes expired keys first", () => {
    const now = 1_700_000_000_000;
    const expiredKey = track("expired@attacker.test");
    recordFailure(expiredKey, now - WINDOW_MS - 1);

    const target = track("target@evolocal.ai");
    for (let i = 0; i < MAX_FAILURES - 1; i++) recordFailure(target, now);

    for (let i = 0; i < MAX_TRACKED_KEYS; i++) {
      recordFailure(track(`flood-${i}@attacker.test`), now);
    }

    // One more failure must still lock target because single-shot flood keys were evicted instead.
    recordFailure(target, now);
    expect(isLocked(target, now)).toBe(true);
    expect(isLocked(expiredKey, now)).toBe(false);
  });

  it("keeps tracking new brute-force targets when all MAX_TRACKED_KEYS are actively locked without letting fillers wipe other lockouts", () => {
    const t0 = 1_700_000_000_000;
    const earliestLocked = track("earliest-locked@evolocal.ai");
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure(earliestLocked, t0);

    for (let i = 1; i < MAX_TRACKED_KEYS; i++) {
      const k = track(`locked-${i}@evolocal.ai`);
      for (let j = 0; j < MAX_FAILURES; j++) recordFailure(k, t0 + 1_000);
    }

    // Subsequent single-shot filler flood should evict at most the earliest-expiring locked key
    // and then recycle that single unlocked slot without displacing the remaining 4,999 lockouts.
    for (let i = 0; i < 50; i++) {
      recordFailure(track(`saturated-filler-${i}@attacker.test`), t0 + 2_000);
    }
    expect(isLocked(earliestLocked, t0 + 2_000)).toBe(false);
    expect(isLocked("locked-1@evolocal.ai", t0 + 2_000)).toBe(true);
    expect(isLocked(`locked-${MAX_TRACKED_KEYS - 1}@evolocal.ai`, t0 + 2_000)).toBe(true);

    // A genuinely brute-forced new target can still reach lockout.
    const newTarget = track("new-target@evolocal.ai");
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure(newTarget, t0 + 2_000);
    expect(isLocked(newTarget, t0 + 2_000)).toBe(true);
  });
});
