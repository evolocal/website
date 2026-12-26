const PUBLIC_PAGE_SIZE = 1000;
export const PUBLIC_BENCHMARK_ROW_CAP = 5000;

export interface PageResponse<T> {
  data: T[] | null;
  error: { message: string } | null;
  count: number | null;
}

export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number, withCount: boolean) => PromiseLike<PageResponse<T>>,
  { pageSize = PUBLIC_PAGE_SIZE, cap = PUBLIC_BENCHMARK_ROW_CAP } = {},
): Promise<{ rows: T[]; total: number }> {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error(`Invalid pageSize: ${pageSize}`);
  }
  if (!Number.isInteger(cap) || cap < 0) {
    throw new Error(`Invalid cap: ${cap}`);
  }
  if (cap === 0) {
    return { rows: [], total: 0 };
  }

  const rows: T[] = [];
  let total: number | null = null;
  let from = 0;
  while (rows.length < cap) {
    const to = Math.min(from + pageSize, cap) - 1;
    const res = await fetchPage(from, to, from === 0);
    if (res.error) throw new Error(res.error.message);
    if (from === 0) {
      total =
        typeof res.count === "number" && Number.isFinite(res.count) && res.count >= 0
          ? res.count
          : null;
    }
    const page = res.data ?? [];
    if (page.length === 0) {
      if (total !== null && rows.length < Math.min(total, cap)) {
        throw new Error(
          `Pagination truncated: received ${rows.length} of ${Math.min(total, cap)} expected rows`,
        );
      }
      break;
    }
    const remaining = cap - rows.length;
    if (page.length > remaining) {
      rows.push(...page.slice(0, remaining));
      break;
    }
    rows.push(...page);
    from += page.length;
    if (total !== null && rows.length >= total) break;
  }
  return { rows, total: Math.max(total ?? rows.length, rows.length) };
}
