import type { Locale } from "@/lib/i18n/config";

export interface SearchScopeCard {
  index: string;
  href: string;
  title: string;
  description: string;
  cta: string;
}

export interface SearchMessages {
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
  searchInBenchmarks: (q: string) => string;
  browseDirectory: string;
  tryAnotherTitle: string;
  resultsSummary: (total: number) => string;
  toolsSection: string;
  toolsCount: (n: number) => string;
  filterInDirectory: string;
  benchmarksSection: string;
  benchmarksCount: (n: number) => string;
  viewAllInBenchmarks: string;
  benchmarkPassRate: (pct: string) => string;
  benchmarkSpeed: (tps: string) => string;
  blogSection: string;
  blogCount: (n: number) => string;
  viewAllInBlog: string;
  sectionLoadFailed: (section: string) => string;
  feedSection: string;
  feedCountNote: (n: number) => string;
  readingTime: (mins: number) => string;
  scopes: readonly SearchScopeCard[];
}

export const SEARCH_MESSAGES: Record<Locale, SearchMessages> = {
  en: {
    metaTitle: "Search",
    headingTitle: "Search",
    headingNote: "Tools, benchmarks, blog posts, and feed",
    suggestions: ["GGUF", "ollama", "RAG", "Qwen", "speech", "VRAM"],
    loadingIndex: "Searching site index...",
    loadFailedFallback: "Failed to load search index",
    tryLabel: "Try",
    initialPromptTitle: "Looking for something? Start with a term below",
    notFoundTitle: (q) => `No results for "${q}"`,
    notFoundHint: "Try a shorter query, tool name, model family, or format name.",
    searchInBenchmarks: (q) => `Search "${q}" in Benchmarks`,
    browseDirectory: "Browse full directory",
    tryAnotherTitle: "Try another term",
    resultsSummary: (total) => `${total} ${total === 1 ? "result" : "results"}`,
    toolsSection: "Tools",
    toolsCount: (n) => `${n}`,
    filterInDirectory: "Filter in directory",
    benchmarksSection: "Benchmarks",
    benchmarksCount: (n) => `${n}`,
    viewAllInBenchmarks: "View all in Benchmarks",
    benchmarkPassRate: (pct) => `Pass ${pct}`,
    benchmarkSpeed: (tps) => `${tps} tok/s`,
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
      {
        index: "04",
        href: "/benchmarks",
        title: "Benchmarks",
        description: "Compare verified local LLM pass rates, throughput, and memory fit by hardware.",
        cta: "Open benchmarks",
      },
    ],
  },
  zh: {
    metaTitle: "搜索",
    headingTitle: "搜索",
    headingNote: "工具、实测榜单、博客、动态",
    suggestions: ["量化", "ollama", "RAG", "Qwen", "语音", "硬件"],
    loadingIndex: "正在检索全站索引…",
    loadFailedFallback: "加载搜索索引失败",
    tryLabel: "试试搜索",
    initialPromptTitle: "想找什么？可以从这几个词开始",
    notFoundTitle: (q) => `没有找到和“${q}”相关的内容`,
    notFoundHint: "试试更短的关键词，或者用英文术语：工具名、模型名、格式名都可以。",
    searchInBenchmarks: (q) => `在实测榜单搜索「${q}」`,
    browseDirectory: "浏览全部工具目录",
    tryAnotherTitle: "换个词试试",
    resultsSummary: (total) => `共命中 ${total} 项`,
    toolsSection: "工具",
    toolsCount: (n) => `${n} 个`,
    filterInDirectory: "在目录里筛选",
    benchmarksSection: "实测榜单",
    benchmarksCount: (n) => `${n} 条`,
    viewAllInBenchmarks: "查看全部实测榜单",
    benchmarkPassRate: (pct) => `通过率 ${pct}`,
    benchmarkSpeed: (tps) => `${tps} tok/s`,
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
      {
        index: "04",
        href: "/benchmarks",
        title: "实测榜单",
        description: "按硬件与显存档位对比已核实的本地大模型通过率、速度与内存占用。",
        cta: "查看实测榜单",
      },
    ],
  },
};
