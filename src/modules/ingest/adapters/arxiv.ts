import { fetchFeed } from "./feed";
import type { RawEntry, SourceRow } from "../types";
import type { AdapterContext } from "./rss";

const DAY_MS = 86_400_000;
const MAX_RESULTS = 30;

export async function arxivAdapter(source: SourceRow, context: AdapterContext): Promise<RawEntry[]> {
  if (!source.query) throw new Error("来源缺少检索词");
  const params = new URLSearchParams({
    search_query: source.query,
    sortBy: "submittedDate",
    sortOrder: "descending",
    max_results: String(MAX_RESULTS),
  });
  const feed = await fetchFeed(`https://export.arxiv.org/api/query?${params.toString()}`, {
    // arXiv API 偶发响应较慢，单独放宽超时。
    timeoutMs: 30_000,
    signal: context.signal,
  });
  const cutoff = context.now.getTime() - context.lookbackDays * DAY_MS;

  return feed.entries
    .filter((entry) => entry.title && /^https?:\/\//i.test(entry.url))
    .filter((entry) => !entry.publishedAt || entry.publishedAt.getTime() >= cutoff)
    .map((entry) => ({
      externalId: entry.externalId || entry.url,
      title: entry.title.replace(/\s+/g, " ").trim(),
      url: entry.url,
      publishedAt: entry.publishedAt,
      content: entry.content,
      author: entry.author,
      itemType: "paper",
    }) satisfies RawEntry)
    .slice(0, MAX_RESULTS);
}
