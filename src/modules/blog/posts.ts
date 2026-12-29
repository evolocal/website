import { cacheLife } from "next/cache";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

import type { BlogPost, BlogPostSummary } from "./parse";
import { matchBlogPosts, readAllBlogPosts, toBlogSummary } from "./store";

async function loadCachedBlogPosts(locale: Locale): Promise<BlogPost[]> {
  "use cache";
  cacheLife("hours");
  return readAllBlogPosts(locale);
}

export async function listBlogPosts(locale: Locale = DEFAULT_LOCALE): Promise<BlogPostSummary[]> {
  const posts = await loadCachedBlogPosts(locale);
  return posts.map(toBlogSummary);
}

export async function getBlogPost(slug: string, locale: Locale = DEFAULT_LOCALE): Promise<BlogPost | null> {
  const posts = await loadCachedBlogPosts(locale);
  return posts.find((post) => post.slug === slug) ?? null;
}

export async function listBlogSlugs(locale: Locale = DEFAULT_LOCALE): Promise<Array<{ slug: string; updatedAt: Date }>> {
  const posts = await loadCachedBlogPosts(locale);
  return posts.map((post) => ({ slug: post.slug, updatedAt: post.updatedAt }));
}

export async function getAdjacentBlogPosts(
  slug: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<{ newer: BlogPostSummary | null; older: BlogPostSummary | null }> {
  const posts = await loadCachedBlogPosts(locale);
  const index = posts.findIndex((post) => post.slug === slug);
  if (index === -1) return { newer: null, older: null };
  const newerPost = index > 0 ? posts[index - 1] : undefined;
  const olderPost = index < posts.length - 1 ? posts[index + 1] : undefined;
  return {
    newer: newerPost ? toBlogSummary(newerPost) : null,
    older: olderPost ? toBlogSummary(olderPost) : null,
  };
}

export async function searchBlogPosts(
  query: string,
  limit = 8,
  locale: Locale = DEFAULT_LOCALE,
): Promise<BlogPostSummary[]> {
  const posts = await loadCachedBlogPosts(locale);
  return matchBlogPosts(posts.map(toBlogSummary), query, limit);
}

export async function searchBlogPostsWithTotal(
  query: string,
  limit = 8,
  locale: Locale = DEFAULT_LOCALE,
): Promise<{ posts: BlogPostSummary[]; total: number }> {
  const posts = await loadCachedBlogPosts(locale);
  const summaries = posts.map(toBlogSummary);
  const allMatches = matchBlogPosts(summaries, query, summaries.length || 1);
  return { posts: allMatches.slice(0, limit), total: allMatches.length };
}
