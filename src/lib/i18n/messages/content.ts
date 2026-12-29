import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

import { BLOG_MESSAGES, type BlogMessages } from "./blog";

export interface ContentMessages {
  common: {
    all: string;
    any: string;
    sortLabel: string;
    filtersButton: string;
    clearFilters: string;
    retryLoadIndex: string;
    removeFilterSr: string;
    opensInNewTabSr: string;
    yes: string;
    no: string;
    unlabeled: string;
  };
  toolRow: {
    platformsMore: (listed: string, total: number) => string;
    platformsCount: (total: number) => string;
  };
  spotlight: {
    ariaLabel: string;
    fallbackTagline: string;
    badge: string;
    openSourcePrefix: string;
    pillars: readonly [string, string, string];
    viewDetails: string;
    benchmarksCta: string;
  };
  directory: {
    metaTitle: string;
    metaDescription: string;
    headingTitle: string;
    headingNote: string;
    searchPlaceholder: string;
    sortRecommended: string;
    sortPopular: string;
    sortNewest: string;
    loadingIndex: string;
    filteringItems: string;
    loadFailedFallback: string;
    totalTools: (total: number, q?: string) => string;
    searchMatchScope: string;
    matchedInDetails: string;
    queryChipTitle: string;
    catalogEmptyTitle: string;
    emptyTitle: string;
    emptyWithQuery: string;
    emptyWithoutQuery: string;
    filterGroupTitles: {
      category: string;
      platform: string;
      hardware: string;
      pricing: string;
      open: string;
    };
    filterChipTitles: {
      category: string;
      platform: string;
      pricing: string;
      hardware: string;
      open: string;
    };
    onlyOpenSource: string;
    onlyClosedSource: string;
  };
  toolDetail: {
    notFoundTitle: string;
    breadcrumbAria: string;
    visitWebsite: string;
    benchmarksCta: string;
    sourceRepo: string;
    docs: string;
    communityBadge: string;
    creditLicense: string;
    creditPlatforms: string;
    creditOpenSource: string;
    creditPricing: string;
    creditHardware: string;
    whatItIs: string;
    highlights: string;
    hardwareRequirements: string;
    bestFor: string;
    keyFacts: string;
    factPricing: string;
    factStars: string;
    starsFetchedAt: (date: string) => string;
    factVerifiedAt: string;
    relatedTools: string;
    relatedFeed: string;
    viewAll: string;
    latestFirst: string;
    noRelatedFeed: string;
  };
  feed: {
    metaTitle: string;
    metaDescription: (siteName: string) => string;
    headingTitle: string;
    headingNote: string;
    typeLabel: string;
    sourceLabel: string;
    sortLatest: string;
    sortScore: string;
    loadingIndex: string;
    filteringItems: string;
    loadFailedFallback: string;
    totalItems: (total: number) => string;
    feedEmptyTitle: string;
    emptyTitle: string;
    emptyHint: string;
    chipType: (name: string) => string;
    chipSource: (name: string | number) => string;
  };
  search: {
    metaTitle: string;
    headingTitle: string;
    headingNote: string;
    suggestions: readonly string[];
    loadingIndex: string;
    loadFailedFallback: string;
    tryLabel: string;
    initialPromptTitle: string;
    notFoundTitle: (q: string) => string;
    notFoundHint: string;
    tryAnotherTitle: string;
    resultsSummary: (total: number) => string;
    toolsSection: string;
    toolsCount: (n: number) => string;
    filterInDirectory: string;
    blogSection: string;
    blogCount: (n: number) => string;
    viewAllInBlog: string;
    sectionLoadFailed: (section: string) => string;
    feedSection: string;
    feedCountNote: (n: number) => string;
    readingTime: (mins: number) => string;
    scopes: readonly {
      index: string;
      href: string;
      title: string;
      description: string;
      cta: string;
    }[];
  };
  blog: BlogMessages;
}

const CONTENT_MESSAGES: Record<Locale, ContentMessages> = {
  en: {
    common: {
      all: "All",
      any: "Any",
      sortLabel: "Sort by",
      filtersButton: "Filters",
      clearFilters: "Clear all filters",
      retryLoadIndex: "Retry loading index",
      removeFilterSr: " (click to remove filter)",
      opensInNewTabSr: " (opens in a new tab)",
      yes: "Yes",
      no: "No",
      unlabeled: "Not listed",
    },
    toolRow: {
      platformsMore: (listed, total) => `${listed} +${total - listed.split("/").length}`,
      platformsCount: (total) => `${total} platforms`,
    },
    spotlight: {
      ariaLabel: "Featured community open-source project",
      fallbackTagline:
        "Community open-source workbench for local LLM benchmarking and multi-engine inference management",
      badge: "COMMUNITY",
      openSourcePrefix: "Open source",
      pillars: [
        "Hardware-aware picks",
        "Multiple inference engines",
        "Magpie plugin integration",
      ],
      viewDetails: "View details",
      benchmarksCta: "Benchmarks",
    },
    directory: {
      metaTitle: "Directory",
      metaDescription:
        "Filter verified local AI tools by category, platform, hardware tier, pricing, and open-source status.",
      headingTitle: "Directory",
      headingNote: "Filter by category, platform, hardware tier, and pricing",
      searchPlaceholder: "Search directory, e.g. quantization, ollama, RAG",
      sortRecommended: "Recommended",
      sortPopular: "Popular",
      sortNewest: "Updated",
      loadingIndex: "Loading directory index...",
      filteringItems: "Filtering directory entries...",
      loadFailedFallback: "Failed to load directory data",
      totalTools: (total, q) =>
        `${total} ${total === 1 ? "tool" : "tools"}${q ? ` for "${q}"` : ""}`,
      searchMatchScope: "Matching names, summaries, and details",
      matchedInDetails: "Matched in details",
      queryChipTitle: "Query",
      catalogEmptyTitle: "No tools published yet.",
      emptyTitle: "No tools match these filters",
      emptyWithQuery: "Try a shorter keyword, tool name, or technical term.",
      emptyWithoutQuery: "Relax one or two filters, or browse all tools by category.",
      filterGroupTitles: {
        category: "Category",
        platform: "Platform",
        hardware: "Hardware tier",
        pricing: "Pricing",
        open: "Open source",
      },
      filterChipTitles: {
        category: "Category",
        platform: "Platform",
        pricing: "Pricing",
        hardware: "Hardware",
        open: "Source",
      },
      onlyOpenSource: "Open source only",
      onlyClosedSource: "Closed source only",
    },
    toolDetail: {
      notFoundTitle: "Entry not found",
      breadcrumbAria: "Breadcrumb",
      visitWebsite: "Visit Website",
      benchmarksCta: "Benchmarks",
      sourceRepo: "Repository",
      docs: "Docs",
      communityBadge: "COMMUNITY",
      creditLicense: "License",
      creditPlatforms: "Platforms",
      creditOpenSource: "Open Source",
      creditPricing: "Pricing",
      creditHardware: "Hardware",
      whatItIs: "Overview",
      highlights: "Highlights",
      hardwareRequirements: "Hardware",
      bestFor: "Use Cases",
      keyFacts: "Details",
      factPricing: "Pricing",
      factStars: "GitHub Stars",
      starsFetchedAt: (date) => `Updated ${date}`,
      factVerifiedAt: "Verified",
      relatedTools: "Similar Tools",
      relatedFeed: "Related Updates",
      viewAll: "View all",
      latestFirst: "Latest first",
      noRelatedFeed: "No published feed items mention this tool yet.",
    },
    feed: {
      metaTitle: "Feed",
      metaDescription: (siteName) =>
        `${siteName} feed: curated local AI releases, blog posts, papers, and discussions from vetted sources.`,
      headingTitle: "Feed",
      headingNote: "Releases, blogs, papers, and discussions",
      typeLabel: "Type",
      sourceLabel: "Source",
      sortLatest: "Latest",
      sortScore: "Top",
      loadingIndex: "Loading feed index...",
      filteringItems: "Filtering feed items...",
      loadFailedFallback: "Failed to load feed index",
      totalItems: (total) => `${total} ${total === 1 ? "item" : "items"}`,
      feedEmptyTitle: "No feed items published yet.",
      emptyTitle: "No feed items match these filters",
      emptyHint: "Try another type or source, or return to the full chronological feed.",
      chipType: (name) => `Type: ${name}`,
      chipSource: (name) => `Source: ${name}`,
    },
    search: {
      metaTitle: "Search",
      headingTitle: "Search",
      headingNote: "Tools, blog posts, and feed",
      suggestions: ["GGUF", "ollama", "RAG", "image", "speech", "VRAM"],
      loadingIndex: "Searching site index...",
      loadFailedFallback: "Failed to load search index",
      tryLabel: "Try",
      initialPromptTitle: "Looking for something? Start with a term below",
      notFoundTitle: (q) => `No results for "${q}"`,
      notFoundHint: "Try a shorter query, tool name, model family, or format name.",
      tryAnotherTitle: "Try another term",
      resultsSummary: (total) => `${total} ${total === 1 ? "result" : "results"}`,
      toolsSection: "Tools",
      toolsCount: (n) => `${n}`,
      filterInDirectory: "Filter in directory",
      blogSection: "Blog",
      blogCount: (n) => `${n}`,
      viewAllInBlog: "View all in Blog",
      sectionLoadFailed: (section) => `Failed to load ${section} index.`,
      feedSection: "Feed",
      feedCountNote: (n) => `${n} total · sorted by relevance`,
      readingTime: (mins) => `${mins} min read`,
      scopes: [
        {
          index: "01",
          href: "/directory",
          title: "Directory",
          description: "Match local AI apps by name, tagline, platform, license, or hardware tier.",
          cta: "Browse directory",
        },
        {
          index: "02",
          href: "/blog",
          title: "Blog",
          description: "Search VRAM math, quantization formats, runtime guides, and tuning benchmarks.",
          cta: "Read blog",
        },
        {
          index: "03",
          href: "/feed",
          title: "Feed",
          description: "Find vetted releases, engineering write-ups, papers, and technical updates.",
          cta: "View feed",
        },
      ],
    },
    blog: BLOG_MESSAGES.en,
  },
  zh: {
    common: {
      all: "全部",
      any: "不限",
      sortLabel: "排序方式",
      filtersButton: "筛选条件",
      clearFilters: "清除全部条件",
      retryLoadIndex: "重试加载索引",
      removeFilterSr: "（点击移除这个条件）",
      opensInNewTabSr: "（在新标签页打开）",
      yes: "是",
      no: "否",
      unlabeled: "尚未标注",
    },
    toolRow: {
      platformsMore: (listed, total) => `${listed} 等 ${total} 个平台`,
      platformsCount: (total) => `${total} 个平台`,
    },
    spotlight: {
      ariaLabel: "本社区开源项目推荐",
      fallbackTagline: "本社区开源的本地大模型评测与推理管理工作台，实测质量与速度",
      badge: "社区出品",
      openSourcePrefix: "开源免费",
      pillars: ["按硬件推荐模型", "支持多种推理引擎", "通过插件接入 Magpie"],
      viewDetails: "查看详情",
      benchmarksCta: "社区测评榜",
    },
    directory: {
      metaTitle: "工具目录",
      metaDescription:
        "按分类、平台、算力门槛、收费模式和是否开源筛选本地 AI 工具，每个条目都经过核实并标注了核实日期。",
      headingTitle: "工具目录",
      headingNote: "按分类、平台、算力门槛与收费模式筛选",
      searchPlaceholder: "在目录里搜索，例如：量化、ollama、RAG",
      sortRecommended: "推荐",
      sortPopular: "热门",
      sortNewest: "最近更新",
      loadingIndex: "正在加载目录索引…",
      filteringItems: "正在筛选目录条目…",
      loadFailedFallback: "加载目录数据失败",
      totalTools: (total, q) => `共 ${total} 个工具${q ? `，“${q}”` : ""}`,
      searchMatchScope: "按名称、简介与详情说明匹配",
      matchedInDetails: "详情说明匹配",
      queryChipTitle: "关键词",
      catalogEmptyTitle: "目录里暂时还没有已发布的工具。",
      emptyTitle: "没有符合这些条件的工具",
      emptyWithQuery: "换个更短的关键词试试，比如工具名或者一个英文术语。",
      emptyWithoutQuery: "把一两个条件放宽，或者回到全部工具里按分类浏览。",
      filterGroupTitles: {
        category: "分类",
        platform: "平台",
        hardware: "算力门槛",
        pricing: "收费模式",
        open: "是否开源",
      },
      filterChipTitles: {
        category: "分类",
        platform: "平台",
        pricing: "收费",
        hardware: "算力",
        open: "开源",
      },
      onlyOpenSource: "只看开源",
      onlyClosedSource: "只看闭源",
    },
    toolDetail: {
      notFoundTitle: "没有找到这个条目",
      breadcrumbAria: "面包屑",
      visitWebsite: "访问官网",
      benchmarksCta: "社区测评榜",
      sourceRepo: "源码仓库",
      docs: "文档",
      communityBadge: "社区出品",
      creditLicense: "许可证",
      creditPlatforms: "平台",
      creditOpenSource: "开源",
      creditPricing: "收费",
      creditHardware: "算力门槛",
      whatItIs: "简介",
      highlights: "主要特点",
      hardwareRequirements: "硬件要求",
      bestFor: "适用场景",
      keyFacts: "基本信息",
      factPricing: "收费模式",
      factStars: "GitHub 星标",
      starsFetchedAt: (date) => `更新于 ${date}`,
      factVerifiedAt: "信息核实于",
      relatedTools: "同类工具",
      relatedFeed: "相关动态",
      viewAll: "查看全部",
      latestFirst: "最新在前",
      noRelatedFeed: "暂时没有提到这个工具的已发布动态。",
    },
    feed: {
      metaTitle: "最新动态",
      metaDescription: (siteName) =>
        `${siteName}的动态：本地 AI 领域的版本发布、博客文章、论文和讨论，来自来源白名单。`,
      headingTitle: "最新动态",
      headingNote: "版本发布、博客、论文与讨论",
      typeLabel: "类型",
      sourceLabel: "来源",
      sortLatest: "最新在前",
      sortScore: "按热度",
      loadingIndex: "正在加载动态索引…",
      filteringItems: "正在筛选动态条目…",
      loadFailedFallback: "加载动态索引失败",
      totalItems: (total) => `共 ${total} 条动态`,
      feedEmptyTitle: "暂时还没有已发布的动态。",
      emptyTitle: "没有符合这些条件的动态",
      emptyHint: "换一个类型或来源，或者回到全部动态按时间浏览。",
      chipType: (name) => `类型：${name}`,
      chipSource: (name) => `来源：${name}`,
    },
    search: {
      metaTitle: "搜索",
      headingTitle: "搜索",
      headingNote: "工具、博客、动态",
      suggestions: ["量化", "ollama", "RAG", "图像生成", "语音", "硬件"],
      loadingIndex: "正在检索全站索引…",
      loadFailedFallback: "加载搜索索引失败",
      tryLabel: "试试搜索",
      initialPromptTitle: "想找什么？可以从这几个词开始",
      notFoundTitle: (q) => `没有找到和“${q}”相关的内容`,
      notFoundHint: "试试更短的关键词，或者用英文术语：工具名、模型名、格式名都可以。",
      tryAnotherTitle: "换个词试试",
      resultsSummary: (total) => `共命中 ${total} 项`,
      toolsSection: "工具",
      toolsCount: (n) => `${n} 个`,
      filterInDirectory: "在目录里筛选",
      blogSection: "博客",
      blogCount: (n) => `${n} 篇`,
      viewAllInBlog: "查看全部博客",
      sectionLoadFailed: (section) => `加载${section}索引失败。`,
      feedSection: "动态",
      feedCountNote: (n) => `共 ${n} 条 · 按相关度排序`,
      readingTime: (mins) => `约 ${mins} 分钟`,
      scopes: [
        {
          index: "01",
          href: "/directory",
          title: "工具目录",
          description: "按名称、简介、运行平台、许可证与算力门槛检索本地 AI 工具。",
          cta: "浏览全部工具",
        },
        {
          index: "02",
          href: "/blog",
          title: "原创博客",
          description: "检索显存计算、量化格式、推理引擎与调优实测长文。",
          cta: "浏览全部博客",
        },
        {
          index: "03",
          href: "/feed",
          title: "最新动态",
          description: "检索官方版本发布、论文、博客与社区技术更新。",
          cta: "浏览最新动态",
        },
      ],
    },
    blog: BLOG_MESSAGES.zh,
  },
};

export function getContentMessages(locale: Locale = DEFAULT_LOCALE): ContentMessages {
  return CONTENT_MESSAGES[locale];
}
