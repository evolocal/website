import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { asc, desc, eq } from "drizzle-orm";

import { feedItems, sources, tools, type Database } from "@/db";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import { SITE_URL } from "@/lib/site";
import { renderRobotsTxt } from "@/modules/agent-ready/discovery";
import {
  renderCloudflareHeadersFile,
  writeAgentReadyStaticFiles,
} from "@/modules/agent-ready/export-static";
import { toAgentBenchmarkRecord } from "@/modules/agent-ready/markdown";
import type {
  AgentBenchmarkRecord,
  AgentBlogPostRecord,
  AgentSiteSnapshot,
  AgentToolDetailRecord,
  StaticBenchmarksPayload,
} from "@/modules/agent-ready/types";
import { renderBlogRssXml } from "@/modules/blog/rss";
import { readAllBlogPosts } from "@/modules/blog/store";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";
import type { FeedFacets, ToolFacets } from "@/modules/content/queries";
import { escapeXml, renderRssXml } from "@/modules/content/rss";
import { getToolEnglishSearchFields } from "@/modules/i18n/catalog";
import { approvedItem, newestFirst, publishedTool, starsFirst, verifiedFirst } from "@/modules/search/search-queries";
import { mergeSearchFields } from "@/modules/search/tokenize";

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

export function renderStaticFeedXml(
  items: StaticFeedRecord[],
  siteUrl: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return renderRssXml(items, siteUrl, locale);
}

export function renderStaticBlogFeedXml(
  posts: StaticBlogRecord[],
  siteUrl: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return renderBlogRssXml(posts, siteUrl, locale);
}

function toIsoLastmod(date: Date): string | undefined {
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function renderStaticSitemapXml(
  entries: {
    tools: Array<{ slug: string; updatedAt: Date }>;
    posts?: Array<{ slug: string; updatedAt: Date }>;
  },
  siteUrl: string,
): string {
  const baseUrl = siteUrl.replace(/\/+$/, "");
  const posts = entries.posts ?? [];
  const baseEntries: Array<{ path: string; lastmod?: string; changefreq: string; priority: string }> = [
    { path: "/", changefreq: "daily", priority: "1.0" },
    { path: "/directory", changefreq: "daily", priority: "0.9" },
    { path: "/benchmarks", changefreq: "daily", priority: "0.9" },
    { path: "/benchmarks/core", changefreq: "daily", priority: "0.9" },
    { path: "/benchmarks/vision", changefreq: "daily", priority: "0.8" },
    { path: "/benchmarks/os-ops", changefreq: "daily", priority: "0.8" },
    { path: "/benchmarks/agent", changefreq: "daily", priority: "0.8" },
    { path: "/benchmarks/pelican", changefreq: "weekly", priority: "0.7" },
    { path: "/benchmarks/hardware", changefreq: "daily", priority: "0.8" },
    { path: "/benchmarks/submissions", changefreq: "daily", priority: "0.7" },
    { path: "/blog", changefreq: "weekly", priority: "0.9" },
    { path: "/feed", changefreq: "daily", priority: "0.8" },
    { path: "/about", changefreq: "monthly", priority: "0.4" },
    ...entries.tools.map((tool) => ({
      path: `/tools/${tool.slug}`,
      lastmod: toIsoLastmod(tool.updatedAt),
      changefreq: "weekly",
      priority: "0.8",
    })),
    ...posts.map((post) => ({
      path: `/blog/${post.slug}`,
      lastmod: toIsoLastmod(post.updatedAt),
      changefreq: "weekly",
      priority: "0.8",
    })),
  ];

  const rows = baseEntries.flatMap((entry) => {
    const enUrl = `${baseUrl}${localizePath(entry.path, "en")}`;
    const zhUrl = `${baseUrl}${localizePath(entry.path, "zh")}`;
    const alternates = [
      `    <xhtml:link rel="alternate" hreflang="en" href="${escapeXml(enUrl)}"/>`,
      `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${escapeXml(zhUrl)}"/>`,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(enUrl)}"/>`,
    ];
    return [enUrl, zhUrl].map((loc) =>
      [
        "  <url>",
        `    <loc>${escapeXml(loc)}</loc>`,
        ...alternates,
        ...(entry.lastmod ? [`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`] : []),
        `    <changefreq>${entry.changefreq}</changefreq>`,
        `    <priority>${entry.priority}</priority>`,
        "  </url>",
      ].join("\n"),
    );
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${rows.join("\n")}
</urlset>
`;
}

export function renderStaticRobotsTxt(siteUrl: string, noindex = false): string {
  return renderRobotsTxt(siteUrl, noindex);
}

export function renderCloudflareHeaders(noindex = false): string {
  return renderCloudflareHeadersFile(noindex);
}

export interface ExportStaticResult {
  meta: StaticSiteMeta;
  toolSlugs: string[];
  blogSlugs: string[];
}

export interface PreparedStaticExport extends ExportStaticResult {
  writeDataFiles(targetDir: string): Promise<void>;
  writeFullArtifacts(targetDir: string): Promise<void>;
}

function toStaticBlogRecords(posts: Awaited<ReturnType<typeof readAllBlogPosts>>): StaticBlogRecord[] {
  return posts.map((post) => ({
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
}

function toAgentBlogPostRecords(posts: Awaited<ReturnType<typeof readAllBlogPosts>>): AgentBlogPostRecord[] {
  return posts.map((post) => ({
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
    body: post.body,
  }));
}

interface ExportStaticOptions {
  noindex?: boolean;
  benchmarks?: AgentBenchmarkRecord[];
  strictOfficialCatalog?: boolean;
}

export async function exportStaticDataSnapshots(
  db: Database,
  publicDir: string,
): Promise<ExportStaticResult> {
  const prepared = await buildPreparedStaticExport(db, SITE_URL, "data-only", {});
  await prepared.writeDataFiles(publicDir);
  return { meta: prepared.meta, toolSlugs: prepared.toolSlugs, blogSlugs: prepared.blogSlugs };
}

export async function prepareStaticExport(
  db: Database,
  siteUrl = SITE_URL,
  options: ExportStaticOptions = {},
): Promise<PreparedStaticExport> {
  return buildPreparedStaticExport(db, siteUrl, "full", options);
}

export async function exportStaticArtifacts(
  db: Database,
  publicDir: string,
  siteUrl = SITE_URL,
  options: ExportStaticOptions = {},
): Promise<ExportStaticResult> {
  const prepared = await buildPreparedStaticExport(db, siteUrl, "full", options);
  await prepared.writeFullArtifacts(publicDir);
  return { meta: prepared.meta, toolSlugs: prepared.toolSlugs, blogSlugs: prepared.blogSlugs };
}

async function buildPreparedStaticExport(
  db: Database,
  siteUrl: string,
  mode: "full" | "data-only",
  options: ExportStaticOptions,
): Promise<PreparedStaticExport> {
  const noindex = options.noindex ?? process.env.STATIC_NOINDEX === "1";
  const [toolRows, blogPostsEn, blogPostsZh, feedRows, officialCatalog] = await Promise.all([
    db
      .select({
        slug: tools.slug,
        name: tools.name,
        tagline: tools.tagline,
        summary: tools.summary,
        bestFor: tools.bestFor,
        highlights: tools.highlights,
        category: tools.category,
        platforms: tools.platforms,
        license: tools.license,
        isOpenSource: tools.isOpenSource,
        pricing: tools.pricing,
        hardware: tools.hardware,
        hardwareNote: tools.hardwareNote,
        websiteUrl: tools.websiteUrl,
        repoUrl: tools.repoUrl,
        docsUrl: tools.docsUrl,
        stars: tools.stars,
        featured: tools.featured,
        verifiedAt: tools.verifiedAt,
        updatedAt: tools.updatedAt,
        searchTitle: tools.searchTitle,
        searchBody: tools.searchBody,
      })
      .from(tools)
      .where(publishedTool)
      .orderBy(desc(tools.featured), starsFirst, verifiedFirst, asc(tools.slug)),
    readAllBlogPosts("en"),
    readAllBlogPosts("zh"),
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
        sourceName: sources.name,
        sourceTrust: sources.trust,
        searchTitle: feedItems.searchTitle,
        searchBody: feedItems.searchBody,
      })
      .from(feedItems)
      .innerJoin(sources, eq(sources.id, feedItems.sourceId))
      .where(approvedItem)
      .orderBy(...newestFirst),
    mode === "data-only" || options.benchmarks
      ? Promise.resolve(null)
      : fetchOfficialCatalogData({ strict: options.strictOfficialCatalog }),
  ]);

  const exportedOfficialCatalogSha256 = officialCatalog?.sha256 ?? null;
  const fingerprint = await computePublicContentHash(db, {
    officialCatalogSha256: exportedOfficialCatalogSha256,
  });

  const toolFacets: ToolFacets = {
    total: toolRows.length,
    categories: {},
    platforms: { macos: 0, windows: 0, linux: 0, docker: 0, ios: 0, android: 0, web: 0 },
    pricing: { open: 0, free: 0, freemium: 0, paid: 0 },
    hardware: { cpu: 0, gpu: 0, "high-end": 0, none: 0 },
    open: 0,
  };
  for (const row of toolRows) {
    if (
      row.category &&
      row.category !== "__proto__" &&
      row.category !== "constructor" &&
      row.category !== "prototype"
    ) {
      const currentCount = Object.hasOwn(toolFacets.categories, row.category)
        ? toolFacets.categories[row.category] ?? 0
        : 0;
      toolFacets.categories[row.category] = currentCount + 1;
    }
    if (Object.hasOwn(toolFacets.pricing, row.pricing)) {
      toolFacets.pricing[row.pricing] += 1;
    }
    if (Object.hasOwn(toolFacets.hardware, row.hardware)) {
      toolFacets.hardware[row.hardware] += 1;
    }
    if (row.isOpenSource) toolFacets.open += 1;
    for (const platform of row.platforms) {
      if (Object.hasOwn(toolFacets.platforms, platform)) {
        toolFacets.platforms[platform] += 1;
      }
    }
  }

  const staticTools: StaticToolRecord[] = toolRows.map((row) => {
    const enSearch = getToolEnglishSearchFields(row.slug, row.name);
    return {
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
      searchTitle: mergeSearchFields(row.searchTitle, enSearch.searchTitle),
      searchBody: mergeSearchFields(row.searchBody, enSearch.searchBody),
    };
  });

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
    sourceName: row.sourceName,
    sourceTrust: row.sourceTrust,
    searchTitle: row.searchTitle,
    searchBody: row.searchBody,
  }));

  const feedFacets: FeedFacets = { types: {}, sources: [] };
  const sourceNames = new Map<number, string>();
  for (const row of staticFeed) {
    feedFacets.types[row.itemType] = (feedFacets.types[row.itemType] ?? 0) + 1;
    if (!sourceNames.has(row.sourceId)) sourceNames.set(row.sourceId, row.sourceName);
  }
  feedFacets.sources = [...sourceNames]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const staticBlogEn = toStaticBlogRecords(blogPostsEn);
  const staticBlogZh = toStaticBlogRecords(blogPostsZh);

  const toolsPayload: StaticToolsPayload = {
    tools: staticTools,
    facets: toolFacets,
  };
  const blogPayloadEn: StaticBlogPayload = { posts: staticBlogEn };
  const blogPayloadZh: StaticBlogPayload = { posts: staticBlogZh };
  const feedPayload: StaticFeedPayload = {
    items: staticFeed,
    facets: feedFacets,
  };
  const meta: StaticSiteMeta = {
    contentHash: fingerprint.hash,
    officialCatalogSha256: exportedOfficialCatalogSha256,
    generatedAt: new Date().toISOString(),
    counts: fingerprint.counts,
  };

  const agentBenchmarks: AgentBenchmarkRecord[] =
    options.benchmarks ?? (officialCatalog?.benchmarks.map(toAgentBenchmarkRecord) ?? []);
  const benchmarksPayload: StaticBenchmarksPayload = {
    benchmarks: agentBenchmarks,
    sha256: exportedOfficialCatalogSha256,
    generatedAt: meta.generatedAt,
  };

  const writeDataFiles = async (targetDir: string): Promise<void> => {
    const dataDir = path.join(targetDir, "data");
    await mkdir(dataDir, { recursive: true });
    await Promise.all([
      writeFile(path.join(dataDir, "tools.json"), JSON.stringify(toolsPayload), "utf8"),
      writeFile(path.join(dataDir, "blog.json"), JSON.stringify(blogPayloadEn), "utf8"),
      writeFile(path.join(dataDir, "blog.zh.json"), JSON.stringify(blogPayloadZh), "utf8"),
      writeFile(path.join(dataDir, "feed.json"), JSON.stringify(feedPayload), "utf8"),
      writeFile(path.join(dataDir, "benchmarks.json"), JSON.stringify(benchmarksPayload), "utf8"),
      writeFile(path.join(dataDir, "meta.json"), JSON.stringify(meta, null, 2), "utf8"),
    ]);
  };

  const writeFullArtifacts = async (targetDir: string): Promise<void> => {
    const blogTargetDir = path.join(targetDir, "blog");
    const zhTargetDir = path.join(targetDir, "zh");
    const zhBlogTargetDir = path.join(targetDir, "zh", "blog");
    await Promise.all([
      mkdir(blogTargetDir, { recursive: true }),
      mkdir(zhTargetDir, { recursive: true }),
      mkdir(zhBlogTargetDir, { recursive: true }),
    ]);

    const toolDetails: AgentToolDetailRecord[] = toolRows.map((row) => ({
      slug: row.slug,
      name: row.name,
      tagline: row.tagline,
      summary: row.summary,
      bestFor: row.bestFor,
      highlights: row.highlights,
      category: row.category,
      platforms: row.platforms,
      license: row.license,
      isOpenSource: row.isOpenSource,
      pricing: row.pricing,
      hardware: row.hardware,
      hardwareNote: row.hardwareNote,
      websiteUrl: row.websiteUrl,
      repoUrl: row.repoUrl,
      docsUrl: row.docsUrl,
      stars: row.stars,
      featured: row.featured,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    }));

    const agentSnapshot: AgentSiteSnapshot = {
      tools: staticTools,
      toolDetails,
      blogEn: toAgentBlogPostRecords(blogPostsEn),
      blogZh: toAgentBlogPostRecords(blogPostsZh),
      feed: staticFeed,
      benchmarks: agentBenchmarks,
      generatedAt: meta.generatedAt,
    };

    await Promise.all([
      writeDataFiles(targetDir),
      writeFile(path.join(targetDir, "feed.xml"), renderStaticFeedXml(staticFeed, siteUrl, "en"), "utf8"),
      writeFile(path.join(zhTargetDir, "feed.xml"), renderStaticFeedXml(staticFeed, siteUrl, "zh"), "utf8"),
      writeFile(path.join(blogTargetDir, "feed.xml"), renderStaticBlogFeedXml(staticBlogEn, siteUrl, "en"), "utf8"),
      writeFile(path.join(zhBlogTargetDir, "feed.xml"), renderStaticBlogFeedXml(staticBlogZh, siteUrl, "zh"), "utf8"),
      writeFile(
        path.join(targetDir, "sitemap.xml"),
        renderStaticSitemapXml(
          {
            tools: toolRows.map((row) => ({ slug: row.slug, updatedAt: row.updatedAt })),
            posts: blogPostsEn.map((post) => ({ slug: post.slug, updatedAt: post.updatedAt })),
          },
          siteUrl,
        ),
        "utf8",
      ),
      writeFile(path.join(targetDir, "robots.txt"), renderStaticRobotsTxt(siteUrl, noindex), "utf8"),
      writeFile(path.join(targetDir, "_headers"), renderCloudflareHeaders(noindex), "utf8"),
      writeAgentReadyStaticFiles({
        publicDir: targetDir,
        siteUrl,
        snapshot: agentSnapshot,
      }),
    ]);
  };

  return {
    meta,
    toolSlugs: staticTools.map((tool) => tool.slug),
    blogSlugs: staticBlogEn.map((post) => post.slug),
    writeDataFiles,
    writeFullArtifacts,
  };
}
