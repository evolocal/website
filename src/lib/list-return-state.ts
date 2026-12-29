const STORAGE_PREFIX = "evolocal:list-return:v1:";
const MAX_AGE_MS = 30 * 60 * 1000;

export interface ListReturnSnapshot {
  scrollY: number;
  openedItemKey?: string;
  openedIndex?: number;
  savedAt: number;
  data?: unknown;
}

const memoryStore = new Map<string, ListReturnSnapshot>();

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function saveListReturnSnapshot(
  key: string,
  snapshot: Omit<ListReturnSnapshot, "savedAt">,
  options?: { persist?: boolean },
): void {
  const entry: ListReturnSnapshot = { ...snapshot, savedAt: Date.now() };
  memoryStore.set(key, entry);
  if (options?.persist === false || typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length <= 250_000) {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
    } else {
      const compact: ListReturnSnapshot = {
        scrollY: entry.scrollY,
        openedItemKey: entry.openedItemKey,
        openedIndex: entry.openedIndex,
        savedAt: entry.savedAt,
      };
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(compact));
    }
  } catch {
    return;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSnapshot(raw: unknown): ListReturnSnapshot | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.scrollY !== "number" || typeof raw.savedAt !== "number") return null;
  return {
    scrollY: raw.scrollY,
    savedAt: raw.savedAt,
    openedItemKey: typeof raw.openedItemKey === "string" ? raw.openedItemKey : undefined,
    openedIndex: typeof raw.openedIndex === "number" ? raw.openedIndex : undefined,
    data: raw.data,
  };
}

export function readListReturnSnapshot(key: string): ListReturnSnapshot | null {
  const now = Date.now();
  const inMemory = memoryStore.get(key);
  if (inMemory && now - inMemory.savedAt <= MAX_AGE_MS) {
    return inMemory;
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = parseSnapshot(JSON.parse(raw));
    if (!parsed || now - parsed.savedAt > MAX_AGE_MS) {
      return null;
    }
    memoryStore.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function clearListReturnSnapshot(key: string): void {
  memoryStore.delete(key);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    return;
  }
}

function jumpToY(top: number): void {
  const safeTop = Math.max(0, top);
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  window.scrollTo({ top: safeTop, left: 0, behavior: "instant" });
  root.style.scrollBehavior = previous;
}

export function scrollToListTop(target: HTMLElement | null): void {
  if (typeof window === "undefined") return;
  const navOffset = 96;
  const top = target
    ? Math.max(0, target.getBoundingClientRect().top + window.scrollY - navOffset)
    : 0;
  if (prefersReducedMotion()) {
    jumpToY(top);
    return;
  }
  window.scrollTo({ top, behavior: "smooth" });
}

export function restoreScrollInstant(options: {
  scrollY: number;
  itemSelector?: string;
  fallbackItemSelector?: string;
}): void {
  if (typeof window === "undefined") return;
  if (options.itemSelector) {
    const target = document.querySelector<HTMLElement>(options.itemSelector);
    if (target) {
      jumpToY(options.scrollY);
      return;
    }
    if (options.fallbackItemSelector) {
      const neighbour = document.querySelector<HTMLElement>(options.fallbackItemSelector);
      if (neighbour) {
        const navOffset = 112;
        const top = Math.max(0, neighbour.getBoundingClientRect().top + window.scrollY - navOffset);
        jumpToY(top);
        return;
      }
    }
  }
  jumpToY(options.scrollY);
}
