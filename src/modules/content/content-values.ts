import { TOOL_CATEGORY_BY_ID } from "./contracts";
import { toSearchField } from "@/modules/search/tokenize";

import type { ToolInput } from "./schemas";

export function repoFullNameOf(repoUrl: string | null | undefined): string | null {
  const match = repoUrl ? /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/.exec(repoUrl) : null;
  return match?.[1] && match?.[2] ? `${match[1]}/${match[2]}` : null;
}

export function toolContentValues(input: ToolInput & { verifiedAt?: Date | null }) {
  const category = TOOL_CATEGORY_BY_ID[input.category];
  return {
    slug: input.slug,
    name: input.name,
    tagline: input.tagline,
    summary: input.summary,
    bestFor: input.bestFor,
    highlights: input.highlights,
    category: input.category,
    platforms: input.platforms,
    license: input.license,
    isOpenSource: input.isOpenSource,
    pricing: input.pricing,
    hardware: input.hardware,
    hardwareNote: input.hardwareNote ?? null,
    websiteUrl: input.websiteUrl,
    repoUrl: input.repoUrl ?? null,
    repoFullName: repoFullNameOf(input.repoUrl),
    docsUrl: input.docsUrl ?? null,
    featured: input.featured,
    published: input.published,
    verifiedAt: input.verifiedAt ?? null,
    searchTitle: toSearchField(input.name, input.tagline),
    searchBody: toSearchField(input.summary, input.bestFor, input.license, category.label, category.en),
  };
}

export function feedItemSearchValues(item: {
  title: string;
  titleZh?: string | null;
  excerpt: string;
  summaryZh?: string | null;
}) {
  return {
    searchTitle: toSearchField(item.title, item.titleZh),
    searchBody: toSearchField(item.excerpt, item.summaryZh),
  };
}
