import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { createLogger, serializeError } from "@/lib/logger";
import { queryTokenGroups, scoreSearchRecord } from "@/modules/search/tokenize";

import { parseBlogPostSource, type BlogPost, type BlogPostSummary } from "./parse";

const logger = createLogger("blog:store");

export function toBlogSummary(post: BlogPost): BlogPostSummary {
  const { body: _body, ...summary } = post;
  void _body;
  return summary;
}

export function scoreBlogRecord(
  record: { searchTitle: string; searchBody: string },
  queryGroups: string[][],
): number {
  return scoreSearchRecord(record, queryGroups);
}

function isEnoentError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

async function readLocalizedPostFile(
  slug: string,
  locale: Locale,
): Promise<{ source: string; filePath: string } | null> {
  const candidates =
    locale === "en" ? (["index.en.md", "index.md"] as const) : (["index.zh.md", "index.md"] as const);
  for (const filename of candidates) {
    const filePath = path.join(process.cwd(), "content", "blog", slug, filename);
    try {
      const source = await readFile(filePath, "utf8");
      return { source, filePath };
    } catch (error) {
      if (isEnoentError(error)) continue;
      logger.error("blog_post_parse_failed", {
        slug,
        file: filePath,
        locale,
        error: serializeError(error),
      });
      throw error;
    }
  }
  logger.warn("blog_post_parse_failed", {
    slug,
    file: path.join(process.cwd(), "content", "blog", slug, candidates[0]),
    locale,
    error: "missing_markdown_file",
  });
  return null;
}

export async function readAllBlogPosts(locale: Locale = DEFAULT_LOCALE): Promise<BlogPost[]> {
  let entries;
  try {
    entries = await readdir(path.join(process.cwd(), "content", "blog"), { withFileTypes: true });
  } catch (error) {
    if (isEnoentError(error)) {
      logger.warn("blog_dir_missing", { dir: path.join(process.cwd(), "content", "blog"), locale });
      return [];
    }
    logger.error("blog_dir_read_failed", {
      dir: path.join(process.cwd(), "content", "blog"),
      locale,
      error: serializeError(error),
    });
    throw error;
  }

  const parsed = await Promise.all(
    entries.map(async (entry) => {
      if (entry.isDirectory()) {
        const loaded = await readLocalizedPostFile(entry.name, locale);
        if (!loaded) return null;
        try {
          return parseBlogPostSource(loaded.source, entry.name);
        } catch (error) {
          logger.error("blog_post_parse_failed", {
            slug: entry.name,
            file: loaded.filePath,
            locale,
            error: serializeError(error),
          });
          throw error;
        }
      }
      if (entry.isFile() && entry.name.endsWith(".md")) {
        const slug = entry.name.slice(0, -3);
        const filePath = path.join(process.cwd(), "content", "blog", entry.name);
        try {
          const source = await readFile(filePath, "utf8");
          return parseBlogPostSource(source, slug);
        } catch (error) {
          logger.error("blog_post_parse_failed", {
            slug,
            file: filePath,
            locale,
            error: serializeError(error),
          });
          throw error;
        }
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
