import Link from "next/link";
import { X } from "lucide-react";
import { Suspense } from "react";
import type { Metadata } from "next";

import {
  COMMUNITY_SPOTLIGHT_SLUG,
  CommunityToolSpotlight,
} from "@/components/site/community-tool-spotlight";
import { ActiveFilters, FilterPanel, SortLinks, directoryFilterGroups } from "@/components/site/filters";
import { FilterLayout } from "@/components/site/filter-layout";
import { StaticDirectoryView } from "@/components/site/static-directory-view";
import { ToolRow } from "@/components/site/tool-row";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { ListSkeleton } from "@/components/ui/skeleton";
import { SectionHeading } from "@/components/ui/section-heading";
import { IS_STATIC_EXPORT } from "@/lib/static-export";
import { HARDWARE_LABELS, PLATFORM_LABELS, PRICING_LABELS, toolCategory } from "@/modules/content/contracts";
import {
  buildHref,
  parseToolFilters,
  toggleParam,
  toolFiltersToParams,
  totalPages,
  type Params,
} from "@/modules/content/filters";
import { PAGE_SIZE, getTool, getToolFacets, listTools, listTopics } from "@/modules/content/queries";
import type { StaticToolRecord } from "@/modules/static/types";
import { SITE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(SITE_URL),
    title: "工具目录",
    description: "按分类、平台、算力门槛、收费模式、是否开源和所属专题筛选本地 AI 工具，每个条目都经过核实并标注了核实日期。",
    alternates: { canonical: "/directory" },
  };
}

type Props = PageProps<"/directory">;

const FILTER_TITLES = {
  category: "分类",
  platform: "平台",
  pricing: "收费",
  hardware: "算力",
  open: "开源",
  topic: "专题",
} as const;

type FilterKey = keyof typeof FILTER_TITLES;

async function DirectoryBody({ searchParams }: Pick<Props, "searchParams">) {
  const filters = parseToolFilters(await searchParams);
  const [{ items, total }, facets, topicList, spotlightTool] = await Promise.all([
    listTools(filters),
    getToolFacets(),
    listTopics(),
    getTool(COMMUNITY_SPOTLIGHT_SLUG),
  ]);

  const base = toolFiltersToParams(filters);
  const paramsFor = (page: number): Params => ({ ...base, page: page > 1 ? page : undefined });
  const hrefFor = (key: string, value: string) => buildHref("/directory", toggleParam(base, key, value));
  const clearHrefFor = (key: string) => {
    const next: Params = { ...base, page: undefined };
    delete next[key];
    return buildHref("/directory", next);
  };

  const labelFor = (key: FilterKey, value: string): string => {
    switch (key) {
      case "category":
        return toolCategory(value).label;
      case "platform":
        return PLATFORM_LABELS[value as keyof typeof PLATFORM_LABELS] ?? value;
      case "pricing":
        return PRICING_LABELS[value as keyof typeof PRICING_LABELS] ?? value;
      case "hardware":
        return HARDWARE_LABELS[value as keyof typeof HARDWARE_LABELS] ?? value;
      case "open":
        return value === "false" ? "只看闭源" : "只看开源";
      case "topic":
        return topicList.find((topic) => topic.slug === value)?.name ?? value;
    }
  };

  const chips = (Object.keys(FILTER_TITLES) as FilterKey[])
    .filter((key) => filters[key] !== undefined)
    .map((key) => ({
      key,
      label: `${FILTER_TITLES[key]}：${labelFor(key, filters[key] as string)}`,
      href: clearHrefFor(key),
    }));

  const pages = totalPages(total, PAGE_SIZE.tools);
  const hasAnyFilter = filters.q !== "" || chips.length > 0;
  const hiddenParams = Object.fromEntries(
    Object.entries(base).flatMap(([key, value]) =>
      key === "q" || key === "page" || value === undefined || value === "" ? [] : [[key, String(value)]],
    ),
  );

  return (
    <>
      <CommunityToolSpotlight tool={spotlightTool} />

      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <SearchForm
          action="/directory"
          defaultValue={filters.q}
          placeholder="在目录里搜索，例如：量化、ollama、RAG"
          className="w-full sm:w-96"
          hiddenParams={hiddenParams}
        />
        <SortLinks
          label="排序方式"
          current={filters.sort}
          options={[
            { value: "recommended", label: "推荐", href: buildHref("/directory", { ...base, sort: undefined, page: undefined }) },
            { value: "popular", label: "热门", href: buildHref("/directory", { ...base, sort: "popular", page: undefined }) },
            { value: "newest", label: "最近更新", href: buildHref("/directory", { ...base, sort: "newest", page: undefined }) },
          ]}
        />
      </div>

      <FilterLayout
        summary={
          <>
            <p className="font-mono text-[13px] leading-6 text-ink-2">
              共 {total} 个工具{filters.q ? `，“${filters.q}”` : ""}
            </p>
            <ActiveFilters chips={chips} />
          </>
        }
        panel={<FilterPanel groups={directoryFilterGroups({ facets, filters, hrefFor, clearHrefFor, topics: topicList })} />}
        results={
          <>
            {items.length === 0 ? (
              <div className="border-b border-rule py-10">
                <p className="font-display text-xl leading-snug tracking-[-0.01em]">没有符合这些条件的工具</p>
                <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-2">
                  {filters.q
                    ? "换个更短的关键词试试，比如工具名或者一个英文术语。"
                    : "把一两个条件放宽，或者回到全部工具里按分类浏览。"}
                </p>
                {hasAnyFilter && (
                  <Link
                    href="/directory"
                    className="mt-4 inline-flex items-center gap-1.5 border border-ink px-3 py-1.5 text-sm leading-6 text-ink transition-colors hover:bg-ink hover:text-paper"
                  >
                    <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
                    清除全部条件
                  </Link>
                )}
              </div>
            ) : (
              <ul className="border-t border-rule">
                {items.map((tool) => (
                  <ToolRow key={tool.slug} tool={tool} />
                ))}
              </ul>
            )}

            <Pagination page={filters.page} totalPages={pages} hrefFor={(page) => buildHref("/directory", paramsFor(page))} />
          </>
        }
      />
    </>
  );
}

async function StaticDirectoryBody() {
  const defaultFilters = parseToolFilters({});
  const [{ items, total }, facets, topicList, spotlightTool] = await Promise.all([
    listTools(defaultFilters),
    getToolFacets(),
    listTopics(),
    getTool(COMMUNITY_SPOTLIGHT_SLUG),
  ]);
  const initialItems: StaticToolRecord[] = items.map((tool) => ({
    ...tool,
    verifiedAt: tool.verifiedAt?.toISOString() ?? null,
    searchTitle: "",
    searchBody: "",
  }));
  const initialTopics = topicList.map((topic) => ({ slug: topic.slug, name: topic.name }));

  return (
    <>
      <CommunityToolSpotlight tool={spotlightTool} />
      <StaticDirectoryView
        initialItems={initialItems}
        initialTotal={total}
        initialFacets={facets}
        initialTopics={initialTopics}
      />
    </>
  );
}

export default function DirectoryPage({ searchParams }: Props) {
  return (
    <div className="page-container py-10 lg:py-14">
      <SectionHeading as="h1" title="工具目录" note="按分类、平台、算力门槛、所属专题筛选" />
      <Suspense fallback={<ListSkeleton rows={10} className="mt-8" />}>
        {IS_STATIC_EXPORT ? <StaticDirectoryBody /> : <DirectoryBody searchParams={searchParams} />}
      </Suspense>
    </div>
  );
}
