import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { queryTokenGroups } from "@/modules/search/tokenize";

import { parseBlogPostSource, type BlogPost, type BlogPostSummary } from "./parse";

export function toBlogSummary(post: BlogPost): BlogPostSummary {
  const { body: _body, ...summary } = post;
  void _body;
  return summary;
}

export function scoreBlogRecord(
  record: { searchTitle: string; searchBody: string },
  queryGroups: string[][],
): number {
  if (queryGroups.length === 0) return 0;
  const titleWords = record.searchTitle ? record.searchTitle.split(" ") : [];
  const bodyWords = record.searchBody ? record.searchBody.split(" ") : [];

  const matchedTitle = new Set<string>();
  const matchedAny = new Set<string>();
  for (const group of queryGroups) {
    let groupMatched = false;
    for (const token of group) {
      if (matchedTitle.has(token)) {
        groupMatched = true;
        continue;
      }
      if (titleWords.some((word) => word.startsWith(token))) {
        matchedTitle.add(token);
        matchedAny.add(token);
        groupMatched = true;
        continue;
      }
      if (matchedAny.has(token) || bodyWords.some((word) => word.startsWith(token))) {
        matchedAny.add(token);
        groupMatched = true;
      }
    }
    if (!groupMatched) return 0;
  }
  return matchedTitle.size * 2 + matchedAny.size;
}

async function readLocalizedPostFile(dirPath: string, locale: Locale): Promise<string | null> {
  const candidates = locale === "en" ? ["index.en.md", "index.md"] : ["index.zh.md", "index.md"];
  for (const filename of candidates) {
    try {
      return await readFile(path.join(dirPath, filename), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
  }
  return null;
}

export async function readAllBlogPosts(locale: Locale = DEFAULT_LOCALE): Promise<BlogPost[]> {
  let entries;
  try {
    entries = await readdir(path.join(process.cwd(), "content", "blog"), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const parsed = await Promise.all(
    entries.map(async (entry) => {
      if (entry.isDirectory()) {
        const dirPath = path.join(process.cwd(), "content", "blog", entry.name);
        const source = await readLocalizedPostFile(dirPath, locale);
        if (!source) return null;
        return parseBlogPostSource(source, entry.name);
      }
      if (entry.isFile() && entry.name.endsWith(".md")) {
        const slug = entry.name.slice(0, -3);
        const source = await readFile(path.join(process.cwd(), "content", "blog", entry.name), "utf8");
        return parseBlogPostSource(source, slug);
      }
      return null;
    }),
  );

  const published = parsed
    .filter((item): item is NonNullable<typeof item> => item !== null && !item.draft)
    .sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime() || a.slug.localeCompare(b.slug));

  const seen = new Set<string>();
  const numbered: BlogPost[] = published.map((post, index) => {
    if (seen.has(post.slug)) {
      throw new Error(`博客 slug 重复：${post.slug}`);
    }
    seen.add(post.slug);
    return {
      slug: post.slug,
      issueNumber: index + 1,
      title: post.title,
      description: post.description,
      summary: post.summary,
      author: post.author,
      tags: post.tags,
      publishedAt: post.publishedAt,
      updatedAt: post.updatedAt,
      readingMinutes: post.readingMinutes,
      searchTitle: post.searchTitle,
      searchBody: post.searchBody,
      body: post.body,
    };
  });

  return numbered.reverse();
}

export function matchBlogPosts(posts: readonly BlogPostSummary[], query: string, limit = 8): BlogPostSummary[] {
  const groups = queryTokenGroups(query);
  if (groups.length === 0) return [];
  return posts
    .map((post) => ({ post, score: scoreBlogRecord(post, groups) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.post.publishedAt.getTime() - a.post.publishedAt.getTime() ||
        a.post.slug.localeCompare(b.post.slug),
    )
    .slice(0, limit)
    .map(({ post }) => post);
}
