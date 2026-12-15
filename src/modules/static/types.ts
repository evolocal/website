import type { BlogPostSummary } from "@/modules/blog/parse";
import type {
  FeedItemType,
  HardwareTier,
  Platform,
  PricingModel,
  SourceTrust,
} from "@/modules/content/contracts";
import type { FeedFacets, FeedItemListItem, ToolFacets, ToolListItem } from "@/modules/content/queries";

export interface StaticToolRecord {
  slug: string;
  name: string;
  tagline: string;
  category: string;
  platforms: Platform[];
  license: string;
  isOpenSource: boolean;
  pricing: PricingModel;
  hardware: HardwareTier;
  stars: number | null;
  featured: boolean;
  verifiedAt: string | null;
  topicSlugs: string[];
  searchTitle: string;
  searchBody: string;
}

export interface StaticBlogRecord {
  slug: string;
  issueNumber: number;
  title: string;
  description: string;
  summary: string;
  author: string;
  tags: string[];
  publishedAt: string;
  updatedAt: string;
  readingMinutes: number;
  searchTitle: string;
  searchBody: string;
}

export interface StaticFeedRecord {
  id: number;
  sourceId: number;
  url: string;
  title: string;
  titleZh: string | null;
  excerpt: string;
  summaryZh: string | null;
  author: string | null;
  publishedAt: string | null;
  itemType: FeedItemType;
  score: number;
  isFeatured: boolean;
  topicSlugs: string[];
  sourceName: string;
  sourceTrust: SourceTrust;
  searchTitle: string;
  searchBody: string;
}

export interface StaticToolsPayload {
  tools: StaticToolRecord[];
  facets: ToolFacets;
  topics: Array<{ slug: string; name: string }>;
}

export interface StaticFeedPayload {
  items: StaticFeedRecord[];
  facets: FeedFacets;
  topicNames: Record<string, string>;
}

export interface StaticBlogPayload {
  posts: StaticBlogRecord[];
}

export interface StaticSiteMeta {
  contentHash: string;
  officialCatalogSha256?: string | null;
  generatedAt: string;
  counts: {
    tools: number;
    topics: number;
    posts: number;
    feedItems: number;
  };
}

export function toToolListItem(record: StaticToolRecord): ToolListItem {
  return {
    slug: record.slug,
    name: record.name,
    tagline: record.tagline,
    category: record.category,
    platforms: record.platforms,
    license: record.license,
    isOpenSource: record.isOpenSource,
    pricing: record.pricing,
    hardware: record.hardware,
    stars: record.stars,
    featured: record.featured,
    verifiedAt: record.verifiedAt ? new Date(record.verifiedAt) : null,
    topicSlugs: record.topicSlugs,
  };
}

export function toBlogPostSummary(record: StaticBlogRecord): BlogPostSummary {
  return {
    slug: record.slug,
    issueNumber: record.issueNumber,
    title: record.title,
    description: record.description,
    summary: record.summary,
    author: record.author,
    tags: record.tags,
    publishedAt: new Date(record.publishedAt),
    updatedAt: new Date(record.updatedAt),
    readingMinutes: record.readingMinutes,
    searchTitle: record.searchTitle,
    searchBody: record.searchBody,
  };
}

export function toFeedListItem(record: StaticFeedRecord): FeedItemListItem {
  return {
    id: record.id,
    sourceId: record.sourceId,
    url: record.url,
    title: record.title,
    titleZh: record.titleZh,
    excerpt: record.excerpt,
    summaryZh: record.summaryZh,
    author: record.author,
    publishedAt: record.publishedAt ? new Date(record.publishedAt) : null,
    itemType: record.itemType,
    score: record.score,
    isFeatured: record.isFeatured,
    topicSlugs: record.topicSlugs,
    sourceName: record.sourceName,
    sourceTrust: record.sourceTrust,
  };
}
