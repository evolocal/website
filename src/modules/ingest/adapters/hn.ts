import { fetchJson } from "../http";
import type { RawEntry, SourceRow } from "../types";
import type { AdapterContext } from "./rss";

interface AlgoliaStoryIdentity {
  objectID: string;
  title?: string | null;
  url?: string | null;
}

interface AlgoliaStoryEngagement {
  points?: number | null;
  num_comments?: number | null;
  created_at_i?: number;
}

interface AlgoliaStoryBody {
  story_text?: string | null;
  author?: string | null;
}

type AlgoliaStory = AlgoliaStoryIdentity & AlgoliaStoryEngagement & AlgoliaStoryBody;

interface AlgoliaResponse {
  hits: AlgoliaStory[];
}

const MIN_POINTS = 5;

const MAX_HITS = 50;

const SECOND_MS = 1_000;

export async function hnAdapter(source: SourceRow, context: AdapterContext): Promise<RawEntry[]> {
  if (!source.query) throw new Error("来源缺少检索词");
  const since = Math.floor(context.now.getTime() / SECOND_MS) - context.lookbackDays * 86_400;
  const params = new URLSearchParams({
    query: source.query,
    tags: "story",
    restrictSearchableAttributes: "title,url",
    numericFilters: `created_at_i>${since},points>${MIN_POINTS}`,
    hitsPerPage: String(MAX_HITS),
  });
  const data = await fetchJson<AlgoliaResponse>(
    `https://hn.algolia.com/api/v1/search_by_date?${params.toString()}`,
    { signal: context.signal },
  );

  const entries: RawEntry[] = [];
  for (const story of data.hits) {
    if (!story.title || !story.created_at_i) continue;
    const discussionUrl = `https://news.ycombinator.com/item?id=${story.objectID}`;
    const url = story.url || discussionUrl;
    if (!/^https?:\/\//i.test(url)) continue;
    entries.push({
      externalId: story.objectID,
      title: story.title.trim(),
      url,
      publishedAt: new Date(story.created_at_i * SECOND_MS),
      content: story.story_text ?? "",
      author: story.author ?? null,
      itemType: story.url ? "news" : "discussion",
      extra: { points: story.points ?? 0, comments: story.num_comments ?? 0, discussionUrl },
    });
  }
  return entries;
}
