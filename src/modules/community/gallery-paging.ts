export interface GalleryCursor {
  verifiedAt: string;
  submissionId: number;
  caseId: string;
}

interface GalleryCursorMeta {
  cursor?: GalleryCursor | null;
  snapshotBefore?: string | null;
}

export interface GalleryState<T> extends GalleryCursorMeta {
  rows: T[];
  total: number | null;
  done: boolean;
}

export function mergeGalleryCursorPage<T>(
  state: GalleryState<T>,
  page: { rows: T[]; total: number | null; snapshotBefore: string | null },
  pageSize: number,
  keyOf: (row: T) => string,
  cursorOf: (row: T) => GalleryCursor,
): { next: GalleryState<T>; addedCount: number } {
  const seen = new Set(state.rows.map(keyOf));
  const added: T[] = [];
  for (const row of page.rows) {
    const key = keyOf(row);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(row);
  }
  const rows = added.length > 0 ? [...state.rows, ...added] : state.rows;
  const lastRow = page.rows.at(-1);
  const nextCursor = lastRow ? cursorOf(lastRow) : (state.cursor ?? null);
  const effectiveTotal = page.total ?? state.total;
  const done =
    page.rows.length === 0 ||
    page.rows.length < pageSize ||
    (effectiveTotal !== null && rows.length >= effectiveTotal);
  return {
    next: {
      rows,
      total: done ? rows.length : effectiveTotal,
      done,
      cursor: nextCursor,
      snapshotBefore: state.snapshotBefore ?? page.snapshotBefore,
    },
    addedCount: added.length,
  };
}
