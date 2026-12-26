import type { FeedItemType } from "@/modules/content/contracts";

import { htmlToText } from "../normalize";
import { fetchFeed } from "./feed";
import type { AdapterContext, RawEntry, SourceRow } from "../types";

export type { AdapterContext };

const DAY_MS = 86_400_000;

const MAX_ITEMS_PER_SOURCE = 40;

const isHttpUrl = (value: string) => /^https?:\/\//i.test(value);

const VERSION_IN_TITLE = /\d+\.\d+/;

const PATCH_VERSION = /\bv?\d+\.\d+\.([1-9]\d*)(?![.\d])/i;

const PRE_RELEASE_MARKER = /(?:^|[^a-z])(?:alpha|beta|rc|pre|dev|nightly|canary)[.-]?\d*(?![a-z])/i;

function releaseTagFromUrl(url: string | undefined): string {
  if (!url) return "";
  try {
    const { pathname } = new URL(url);
    const match = /\/releases\/tag\/([^/]+)$/i.exec(pathname);
    return match?.[1] ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

export function isStableRelease(title: string, url?: string): boolean {
  const headingTag = title.split(/[:：]/)[0] ?? title;
  const urlTag = releaseTagFromUrl(url);
  if (urlTag && PRE_RELEASE_MARKER.test(urlTag)) return false;
  return VERSION_IN_TITLE.test(headingTag) && !PRE_RELEASE_MARKER.test(headingTag);
}

const normalizeLine = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

export function isEmptyPatchRelease(title: string, content: string, url?: string): boolean {
  const urlTag = releaseTagFromUrl(url);
  const isPatch = PATCH_VERSION.test(urlTag) || PATCH_VERSION.test(title);
  if (!isPatch) return false;

  const cleaned = normalizeLine(htmlToText(content));
  if (!cleaned) return true;

  const normalizedTitle = normalizeLine(title);
  if (cleaned === normalizedTitle) return true;
  if (urlTag && cleaned === normalizeLine(urlTag)) return true;
  return false;
}

export async function rssAdapter(source: SourceRow, context: AdapterContext): Promise<RawEntry[]> {
  if (!source.url) throw new Error("来源缺少订阅地址");
  const isRelease = source.type === "github_releases";
  const itemType: FeedItemType = isRelease ? "release" : "blog";
  const feed = await fetchFeed(source.url, { signal: context.signal });
  const cutoff = context.now.getTime() - context.lookbackDays * DAY_MS;

  return feed.entries
    .filter((entry) => entry.title && isHttpUrl(entry.url))
    .filter((entry) => !isRelease || isStableRelease(entry.title, entry.url))
    .filter((entry) => !entry.publishedAt || entry.publishedAt.getTime() >= cutoff)
    .map((entry) => {
      let title = entry.title.replace(/\s+/g, " ").trim();
      if (isRelease && /^v?\d/.test(title)) title = `${source.name} ${title}`;
      return {
        externalId: entry.externalId || entry.url,
        title,
        url: entry.url,
        publishedAt: entry.publishedAt,
        content: entry.content,
        author: entry.author,
        itemType,
      } satisfies RawEntry;
    })
    .filter((entry) => !isRelease || !isEmptyPatchRelease(entry.title, entry.content, entry.url))
    .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
    .slice(0, MAX_ITEMS_PER_SOURCE);
}
