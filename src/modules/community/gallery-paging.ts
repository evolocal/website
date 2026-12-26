export interface GalleryState<T> {
  rows: T[];
  total: number | null;
  done: boolean;
  rawOffset?: number;
}

export function mergeGalleryPage<T>(
  state: GalleryState<T>,
  page: { rows: T[]; total: number | null },
  pageSize: number,
  keyOf: (row: T) => string,
): GalleryState<T> {
  const seen = new Set(state.rows.map(keyOf));
  const added: T[] = [];
  for (const row of page.rows) {
    const key = keyOf(row);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(row);
  }
  const rows = added.length > 0 ? [...state.rows, ...added] : state.rows;
  const rawOffset = (state.rawOffset ?? state.rows.length) + page.rows.length;
  const effectiveTotal = page.total ?? state.total;
  const stalled = page.rows.length > 0 && added.length === 0;
  const done =
    page.rows.length === 0 ||
    page.rows.length < pageSize ||
    stalled ||
    (effectiveTotal ?? Infinity) <= rows.length ||
    (effectiveTotal ?? Infinity) <= rawOffset;
  return { rows, total: done ? rows.length : effectiveTotal, done, rawOffset };
}
