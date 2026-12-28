import { TOOL_CATEGORY_BY_ID } from "./contracts";
import { getToolEnOverlay } from "@/modules/i18n/catalog";
import { toSearchField } from "@/modules/search/tokenize";

import type { ToolInput } from "./schemas";

function valueOrNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

export function repoFullNameOf(repoUrl: string | null | undefined): string | null {
  const match = repoUrl ? /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/.exec(repoUrl) : null;
  return match?.[1] && match?.[2] ? `${match[1]}/${match[2]}` : null;
}

export function toolContentValues(input: ToolInput & { verifiedAt?: Date | null }) {
  const category = TOOL_CATEGORY_BY_ID[input.category];
  const overlay = getToolEnOverlay(input.slug);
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
    hardwareNote: valueOrNull(input.hardwareNote),
    websiteUrl: input.websiteUrl,
    repoUrl: valueOrNull(input.repoUrl),
    repoFullName: repoFullNameOf(input.repoUrl),
    docsUrl: valueOrNull(input.docsUrl),
    featured: input.featured,
    published: input.published,
    verifiedAt: valueOrNull(input.verifiedAt),
    searchTitle: toSearchField(input.name, overlay?.name, input.tagline, overlay?.tagline),
    searchBody: toSearchField(
      input.summary,
      input.bestFor,
      ...input.highlights,
      input.hardwareNote,
      input.license,
      category.label,
      category.en,
      overlay?.summary,
      overlay?.bestFor,
      ...(overlay?.highlights ?? []),
      overlay?.hardwareNote,
      overlay?.license,
    ),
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
