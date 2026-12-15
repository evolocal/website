import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { asc, desc, eq } from "drizzle-orm";

import { feedItems, sources, tools, topics, type Database } from "@/db";
import { SECURITY_HEADERS } from "@/lib/security-headers";
import { SITE_URL } from "@/lib/site";
import { renderBlogRssXml } from "@/modules/blog/rss";
import { readAllBlogPosts } from "@/modules/blog/store";
import type { FeedFacets, ToolFacets } from "@/modules/content/queries";
import { escapeXml, renderRssXml } from "@/modules/content/rss";
import { approvedItem, newestFirst, publishedTool, starsFirst, verifiedFirst } from "@/modules/search/search-queries";

import { computePublicContentHash } from "./public-hash";
import type {
  StaticBlogPayload,
  StaticBlogRecord,
  StaticFeedPayload,
  StaticFeedRecord,
  StaticSiteMeta,
  StaticToolRecord,
  StaticToolsPayload,
} from "./types";

export function renderStaticFeedXml(items: StaticFeedRecord[], siteUrl: string): string {
  return renderRssXml(items, siteUrl);
}

export function renderStaticBlogFeedXml(posts: StaticBlogRecord[], siteUrl: string): string {
  return renderBlogRssXml(posts, siteUrl);
}

export function renderStaticSitemapXml(
  entries: {
    tools: Array<{ slug: string; updatedAt: Date }>;
    posts?: Array<{ slug: string; updatedAt: Date }>;
  },
  siteUrl: string,
): string {
  const posts = entries.posts ?? [];
  const urls: Array<{ loc: string; lastmod?: string; changefreq: string; priority: string }> = [
    { loc: `${siteUrl}/`, changefreq: "daily", priority: "1.0" },
    { loc: `${siteUrl}/directory`, changefreq: "daily", priority: "0.9" },
    { loc: `${siteUrl}/benchmarks`, changefreq: "daily", priority: "0.9" },
    { loc: `${siteUrl}/blog`, changefreq: "weekly", priority: "0.9" },
    { loc: `${siteUrl}/feed`, changefreq: "daily", priority: "0.8" },
    { loc: `${siteUrl}/about`, changefreq: "monthly", priority: "0.4" },
    ...entries.tools.map((tool) => ({
      loc: `${siteUrl}/tools/${tool.slug}`,
      lastmod: tool.updatedAt.toISOString(),
      changefreq: "weekly",
      priority: "0.8",
    })),
    ...posts.map((post) => ({
      loc: `${siteUrl}/blog/${post.slug}`,
      lastmod: post.updatedAt.toISOString(),
      changefreq: "weekly",
      priority: "0.8",
    })),
  ];

  const rows = urls.map((entry) =>
    [
      "  <url>",
      `    <loc>${escapeXml(entry.loc)}</loc>`,
      ...(entry.lastmod ? [`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`] : []),
      `    <changefreq>${entry.changefreq}</changefreq>`,
      `    <priority>${entry.priority}</priority>`,
      "  </url>",
    ].join("\n"),
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rows.join("\n")}
</urlset>
`;
}

export function renderStaticRobotsTxt(siteUrl: string, noindex = false): string {
  if (noindex) {
    return ["User-Agent: *", "Disallow: /", ""].join("\n");
  }
  return [
    "User-Agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /api",
    "Disallow: /search",
    "",
    `Sitemap: ${siteUrl}/sitemap.xml`,
    "",
  ].join("\n");
}

export function renderCloudflareHeaders(noindex = false): string {
  const securityLines = [
    ...SECURITY_HEADERS.map((header) => `  ${header.key}: ${header.value}`),
    ...(noindex ? ["  X-Robots-Tag: noindex, nofollow"] : []),
  ];
  return [
    "/*",
    ...securityLines,
    "",
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/data/*",
    "  Cache-Control: public, max-age=300, must-revalidate",
    "",
    "/feed.xml",
    "  Content-Type: application/rss+xml; charset=utf-8",
    "  Cache-Control: public, max-age=300",
    "",
    "/blog/feed.xml",
    "  Content-Type: application/rss+xml; charset=utf-8",
    "  Cache-Control: public, max-age=300",
    "",
    "/admin",
    "  Cache-Control: no-store, max-age=0",
    "  X-Robots-Tag: noindex, nofollow",
    "",
    "/admin/*",
    "  Cache-Control: no-store, max-age=0",
    "  X-Robots-Tag: noindex, nofollow",
    "",
  ].join("\n");
}

export interface ExportStaticResult {
  meta: StaticSiteMeta;
  toolSlugs: string[];
  blogSlugs: string[];
}

export async function exportStaticArtifacts(
  db: Database,
  publicDir: string,
  siteUrl = SITE_URL,
  options: { noindex?: boolean } = {},
): Promise<ExportStaticResult> {
  const noindex = options.noindex ?? process.env.STATIC_NOINDEX === "1";
  const [toolRows, topicRows, blogPosts, feedRows, fingerprint] = await Promise.all([
    db
      .select({
        slug: tools.slug,
        name: tools.name,
        tagline: tools.tagline,
        category: tools.category,
        platforms: tools.platforms,
        license: tools.license,
        isOpenSource: tools.isOpenSource,
        pricing: tools.pricing,
        hardware: tools.hardware,
        stars: tools.stars,
        featured: tools.featured,
        verifiedAt: tools.verifiedAt,
        updatedAt: tools.updatedAt,
        topicSlugs: tools.topicSlugs,
        searchTitle: tools.searchTitle,
        searchBody: tools.searchBody,
      })
      .from(tools)
      .where(publishedTool)
      .orderBy(desc(tools.featured), starsFirst, verifiedFirst, asc(tools.slug)),
    db
      .select({ slug: topics.slug, name: topics.name })
      .from(topics)
      .where(eq(topics.published, true))
      .orderBy(asc(topics.sortOrder), asc(topics.id)),
    readAllBlogPosts(),
    db
      .select({
        id: feedItems.id,
        sourceId: feedItems.sourceId,
        url: feedItems.url,
        title: feedItems.title,
        titleZh: feedItems.titleZh,
        excerpt: feedItems.excerpt,
        summaryZh: feedItems.summaryZh,
        author: feedItems.author,
        publishedAt: feedItems.publishedAt,
        itemType: feedItems.itemType,
        score: feedItems.score,
        isFeatured: feedItems.isFeatured,
        topicSlugs: feedItems.topicSlugs,
        sourceName: sources.name,
        sourceTrust: sources.trust,
        searchTitle: feedItems.searchTitle,
        searchBody: feedItems.searchBody,
      })
      .from(feedItems)
      .innerJoin(sources, eq(sources.id, feedItems.sourceId))
      .where(approvedItem)
      .orderBy(...newestFirst),
    computePublicContentHash(db),
  ]);

  const toolFacets: ToolFacets = {
    total: toolRows.length,
    categories: {},
    platforms: { macos: 0, windows: 0, linux: 0, docker: 0, ios: 0, android: 0, web: 0 },
    pricing: { open: 0, free: 0, freemium: 0, paid: 0 },
    hardware: { cpu: 0, gpu: 0, "high-end": 0, none: 0 },
    open: 0,
  };
  for (const row of toolRows) {
    toolFacets.categories[row.category] = (toolFacets.categories[row.category] ?? 0) + 1;
    toolFacets.pricing[row.pricing] += 1;
    toolFacets.hardware[row.hardware] += 1;
    if (row.isOpenSource) toolFacets.open += 1;
    for (const platform of row.platforms) toolFacets.platforms[platform] += 1;
  }

  const staticTools: StaticToolRecord[] = toolRows.map((row) => ({
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    category: row.category,
    platforms: row.platforms,
    license: row.license,
    isOpenSource: row.isOpenSource,
    pricing: row.pricing,
    hardware: row.hardware,
    stars: row.stars,
    featured: row.featured,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    topicSlugs: row.topicSlugs,
    searchTitle: row.searchTitle,
    searchBody: row.searchBody,
  }));

  const staticFeed: StaticFeedRecord[] = feedRows.map((row) => ({
    id: row.id,
    sourceId: row.sourceId,
    url: row.url,
    title: row.title,
    titleZh: row.titleZh,
    excerpt: row.excerpt,
    summaryZh: row.summaryZh,
    author: row.author,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    itemType: row.itemType,
    score: row.score,
    isFeatured: row.isFeatured,
    topicSlugs: row.topicSlugs,
    sourceName: row.sourceName,
    sourceTrust: row.sourceTrust,
    searchTitle: row.searchTitle,
    searchBody: row.searchBody,
  }));

  const feedFacets: FeedFacets = { topics: {}, types: {}, sources: [] };
  const sourceNames = new Map<number, string>();
  for (const row of staticFeed) {
    for (const topicSlug of row.topicSlugs) {
      feedFacets.topics[topicSlug] = (feedFacets.topics[topicSlug] ?? 0) + 1;
    }
    feedFacets.types[row.itemType] = (feedFacets.types[row.itemType] ?? 0) + 1;
    if (!sourceNames.has(row.sourceId)) sourceNames.set(row.sourceId, row.sourceName);
  }
  feedFacets.sources = [...sourceNames]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const topicNames = Object.fromEntries(topicRows.map((topic) => [topic.slug, topic.name]));

  const staticBlog: StaticBlogRecord[] = blogPosts.map((post) => ({
    slug: post.slug,
    issueNumber: post.issueNumber,
    title: post.title,
    description: post.description,
    summary: post.summary,
    author: post.author,
    tags: post.tags,
    publishedAt: post.publishedAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    readingMinutes: post.readingMinutes,
    searchTitle: post.searchTitle,
    searchBody: post.searchBody,
  }));

  const toolsPayload: StaticToolsPayload = {
    tools: staticTools,
    facets: toolFacets,
    topics: topicRows,
  };
  const blogPayload: StaticBlogPayload = { posts: staticBlog };
  const feedPayload: StaticFeedPayload = {
    items: staticFeed,
    facets: feedFacets,
    topicNames,
  };
  const meta: StaticSiteMeta = {
    contentHash: fingerprint.hash,
    officialCatalogSha256: fingerprint.officialCatalogSha256,
    generatedAt: new Date().toISOString(),
    counts: fingerprint.counts,
  };

  const dataDir = path.join(publicDir, "data");
  const blogPublicDir = path.join(publicDir, "blog");
  await Promise.all([mkdir(dataDir, { recursive: true }), mkdir(blogPublicDir, { recursive: true })]);

  await Promise.all([
    writeFile(path.join(dataDir, "tools.json"), JSON.stringify(toolsPayload), "utf8"),
    writeFile(path.join(dataDir, "blog.json"), JSON.stringify(blogPayload), "utf8"),
    writeFile(path.join(dataDir, "feed.json"), JSON.stringify(feedPayload), "utf8"),
    writeFile(path.join(dataDir, "meta.json"), JSON.stringify(meta, null, 2), "utf8"),
    writeFile(path.join(publicDir, "feed.xml"), renderStaticFeedXml(staticFeed, siteUrl), "utf8"),
    writeFile(path.join(blogPublicDir, "feed.xml"), renderStaticBlogFeedXml(staticBlog, siteUrl), "utf8"),
    writeFile(
      path.join(publicDir, "sitemap.xml"),
      renderStaticSitemapXml(
        {
          tools: toolRows.map((row) => ({ slug: row.slug, updatedAt: row.updatedAt })),
          posts: blogPosts.map((post) => ({ slug: post.slug, updatedAt: post.updatedAt })),
        },
        siteUrl,
      ),
      "utf8",
    ),
    writeFile(path.join(publicDir, "robots.txt"), renderStaticRobotsTxt(siteUrl, noindex), "utf8"),
    writeFile(path.join(publicDir, "_headers"), renderCloudflareHeaders(noindex), "utf8"),
  ]);

  return {
    meta,
    toolSlugs: staticTools.map((tool) => tool.slug),
    blogSlugs: staticBlog.map((post) => post.slug),
  };
}
