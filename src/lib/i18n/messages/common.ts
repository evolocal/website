import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export interface CommonMessages {
  nav: {
    homeAria: string;
    primaryAria: string;
    directory: string;
    benchmarks: string;
    blog: string;
    feed: string;
    about: string;
    mySpace: string;
    search: string;
    menu: string;
    close: string;
    signInGitHub: string;
    redirecting: string;
  };
  language: {
    ariaLabel: string;
    switchToLabel: string;
    shortTarget: string;
  };
  theme: {
    toLight: string;
    toDark: string;
  };
  footer: {
    homeAria: string;
    bio: string;
    socialAria: string;
    opensInNewTab: string;
    navHeading: string;
    inferyardHeading: string;
    aboutHeading: string;
    inferyardIntro: string;
    downloadStudio: string;
    github: string;
    aboutSite: string;
    feedback: string;
    siteSearch: string;
    blogRss: string;
    sitemap: string;
    rssFeed: string;
  };
  notFound: {
    title: string;
    description: string;
    home: string;
    directory: string;
    benchmarks: string;
    search: string;
  };
  error: {
    title: string;
    badge: string;
    defaultServerMessage: string;
    defaultSiteMessage: string;
    hintSuffix: string;
    retry: string;
  };
  pagination: {
    navAria: string;
    prev: string;
    next: string;
    rangeOf: (start: number, end: number, total: number) => string;
    pageOf: (page: number, totalPages: number) => string;
    pageNumberAria: (page: number) => string;
    pageSizeLabel: string;
    loadingStatus: string;
  };
  listContinuation: {
    showMore: string;
    showNMore: (count: number) => string;
    showLess: string;
    loadingMore: string;
    loadedNMore: (count: number) => string;
    endOfList: string;
    endOfListCount: (total: number) => string;
    tryAgain: string;
    offlineNotice: string;
    emptyDefault: string;
    noMatchDefault: string;
    resetFilters: string;
    newItemsAvailable: (count: number) => string;
    scrollRegionAria: string;
  };
  searchForm: {
    label: string;
    defaultPlaceholder: string;
    submit: string;
    clear: string;
  };
  stamp: {
    unlabeled: string;
    ringText: string;
    centerText: string;
    ariaWithDate: (label: string) => string;
    ariaUnlabeled: string;
  };
  aboutSeal: {
    ariaLabel: string;
    ringText: string;
    centerText: string;
    establishedText: string;
  };
  markdown: {
    opensInNewTab: string;
    referenceAria: (num: string) => string;
    previewAria: (alt: string) => string;
    previewFallback: string;
    fitWindowAria: string;
    zoomInAria: string;
    fitWindow: string;
    zoomIn: string;
    closePreviewAria: string;
    close: string;
    zoomFigureAria: (alt: string) => string;
    zoomFigureFallback: string;
    clickToZoom: string;
  };
  docs: {
    outlineHeading: string;
    outlineNavAria: string;
  };
  inferyardDownload: {
    githubReleases: string;
    githubReleasesTitle: string;
    platformsAria: string;
    cliInstallLabel: string;
    copyCommand: string;
    copiedCommand: string;
    downloadForPlatformTitle: (platform: string, version: string) => string;
    downloadForPlatformSr: (platform: string, version: string) => string;
    platformLinkTitle: (platform: string, version: string, assetName: string) => string;
  };
}

const COMMON_MESSAGES: Record<Locale, CommonMessages> = {
  en: {
    nav: {
      homeAria: "EvoLocal Lab Home",
      primaryAria: "Primary navigation",
      directory: "Directory",
      benchmarks: "Benchmarks",
      blog: "Blog",
      feed: "Feed",
      about: "About",
      mySpace: "My Space",
      search: "Search",
      menu: "Menu",
      close: "Close",
      signInGitHub: "GitHub Sign in",
      redirecting: "Redirecting...",
    },
    language: {
      ariaLabel: "Switch language to Chinese",
      switchToLabel: "中文",
      shortTarget: "中文",
    },
    theme: {
      toLight: "Switch to light theme",
      toDark: "Switch to dark theme",
    },
    footer: {
      homeAria: "EvoLocal Lab Home",
      bio: "Run AI on your own hardware.",
      socialAria: "EvoLocal Lab social links",
      opensInNewTab: " (opens in a new tab)",
      navHeading: "Navigate",
      inferyardHeading: "InferYard",
      aboutHeading: "About",
      inferyardIntro: "Overview",
      downloadStudio: "Download Studio",
      github: "GitHub",
      aboutSite: "About this site",
      feedback: "Feedback",
      siteSearch: "Site search",
      blogRss: "Blog RSS",
      sitemap: "Sitemap",
      rssFeed: "RSS Feed",
    },
    notFound: {
      title: "Page not in catalog",
      description: "The URL may be mistyped, or this entry has been removed. Continue from one of the sections below.",
      home: "Home",
      directory: "Directory",
      benchmarks: "Benchmarks",
      search: "Search",
    },
    error: {
      title: "Unable to load this section",
      badge: "ERROR",
      defaultServerMessage: "The server encountered an error while rendering this page.",
      defaultSiteMessage: "This page encountered an unexpected error while loading.",
      hintSuffix: "Reloading usually fixes it; if the issue persists, please report the URL.",
      retry: "Reload",
    },
    pagination: {
      navAria: "Pagination",
      prev: "Previous page",
      next: "Next page",
      rangeOf: (start, end, total) => `${start}–${end} of ${total}`,
      pageOf: (page, totalPages) => `Page ${page} of ${totalPages}`,
      pageNumberAria: (page) => `Page ${page}`,
      pageSizeLabel: "Rows per page",
      loadingStatus: "Loading page...",
    },
    listContinuation: {
      showMore: "Show more",
      showNMore: (count) => `Show ${count} more`,
      showLess: "Show less",
      loadingMore: "Loading...",
      loadedNMore: (count) => `${count} more loaded`,
      endOfList: "End of list",
      endOfListCount: (total) => `Showing all ${total}`,
      tryAgain: "Try again",
      offlineNotice: "You appear to be offline. Showing already loaded items.",
      emptyDefault: "Nothing here yet.",
      noMatchDefault: "No items match the current filters.",
      resetFilters: "Reset filters",
      newItemsAvailable: (count) => (count === 1 ? "1 new item" : `${count} new items`),
      scrollRegionAria: "Scrollable region",
    },
    searchForm: {
      label: "Search",
      defaultPlaceholder: "Search tools, blog posts, and feed",
      submit: "Search",
      clear: "Clear search",
    },
    stamp: {
      unlabeled: "N/A",
      ringText: "VERIFIED · SOURCES CHECKED · EVOLOCAL LAB · ",
      centerText: "VERIFIED",
      ariaWithDate: (label) => `Verified ${label}`,
      ariaUnlabeled: "Verified: date not listed",
    },
    aboutSeal: {
      ariaLabel: "EvoLocal Lab Verification Seal",
      ringText: "EVOLOCAL LAB · RUN LOCALLY · SOURCES CHECKED · ",
      centerText: "LOCAL AI",
      establishedText: "EST. 2026",
    },
    markdown: {
      opensInNewTab: " (opens in a new tab)",
      referenceAria: (num) => `Reference ${num}`,
      previewAria: (alt) => (alt ? `Image preview: ${alt}` : "Image preview"),
      previewFallback: "Image preview",
      fitWindowAria: "Fit to window",
      zoomInAria: "Zoom in image",
      fitWindow: "Fit",
      zoomIn: "Zoom",
      closePreviewAria: "Close image preview",
      close: "Close",
      zoomFigureAria: (alt) => (alt ? `Zoom image: ${alt}` : "Zoom image"),
      zoomFigureFallback: "Zoom image",
      clickToZoom: "Click to zoom",
    },
    docs: {
      outlineHeading: "On this page",
      outlineNavAria: "Page outline",
    },
    inferyardDownload: {
      githubReleases: "GitHub Releases",
      githubReleasesTitle: "Download from GitHub Releases",
      platformsAria: "InferYard Studio installers",
      cliInstallLabel: "CLI quick install",
      copyCommand: "Copy",
      copiedCommand: "Copied",
      downloadForPlatformTitle: (platform, version) =>
        `Download InferYard Studio v${version} for ${platform}`,
      downloadForPlatformSr: (platform, version) => ` (${platform}, v${version})`,
      platformLinkTitle: (platform, version, assetName) =>
        `Download InferYard Studio v${version} for ${platform} (${assetName})`,
    },
  },
  zh: {
    nav: {
      homeAria: "EvoLocal Lab 首页",
      primaryAria: "主导航",
      directory: "工具目录",
      benchmarks: "实测榜单",
      blog: "博客",
      feed: "最新动态",
      about: "关于",
      mySpace: "我的空间",
      search: "搜索",
      menu: "菜单",
      close: "关闭",
      signInGitHub: "GitHub 登录",
      redirecting: "跳转中...",
    },
    language: {
      ariaLabel: "Switch language to English",
      switchToLabel: "English",
      shortTarget: "EN",
    },
    theme: {
      toLight: "切换到浅色主题",
      toDark: "切换到深色主题",
    },
    footer: {
      homeAria: "EvoLocal Lab 首页",
      bio: "把 AI 跑在自己的设备上。",
      socialAria: "EvoLocal Lab 社交媒体链接",
      opensInNewTab: "（在新标签页打开）",
      navHeading: "导航",
      inferyardHeading: "InferYard",
      aboutHeading: "关于",
      inferyardIntro: "项目介绍",
      downloadStudio: "下载 Studio",
      github: "GitHub",
      aboutSite: "关于本站",
      feedback: "问题反馈",
      siteSearch: "站内搜索",
      blogRss: "博客 RSS",
      sitemap: "站点地图",
      rssFeed: "RSS 订阅",
    },
    notFound: {
      title: "这一页不在目录里",
      description: "地址可能写错了，或者这条内容已经下线。可以从下面几个入口继续。",
      home: "首页",
      directory: "工具目录",
      benchmarks: "实测榜单",
      search: "搜索",
    },
    error: {
      title: "这块内容没能加载出来",
      badge: "出错",
      defaultServerMessage: "服务器在生成这一页时出了错。",
      defaultSiteMessage: "这一页加载时出了点问题。",
      hintSuffix: "多数情况下重新加载一次就好；如果反复出现，请把地址告诉站长。",
      retry: "重新加载",
    },
    pagination: {
      navAria: "分页",
      prev: "上一页",
      next: "下一页",
      rangeOf: (start, end, total) => `第 ${start}–${end} 条，共 ${total} 条`,
      pageOf: (page, totalPages) => `第 ${page} / ${totalPages} 页`,
      pageNumberAria: (page) => `第 ${page} 页`,
      pageSizeLabel: "每页条数",
      loadingStatus: "正在加载分页...",
    },
    listContinuation: {
      showMore: "显示更多",
      showNMore: (count) => `再显示 ${count} 条`,
      showLess: "收起",
      loadingMore: "加载中...",
      loadedNMore: (count) => `已加载 ${count} 条`,
      endOfList: "已到列表末尾",
      endOfListCount: (total) => `已显示全部 ${total} 条`,
      tryAgain: "重试",
      offlineNotice: "当前处于离线状态，保留已加载内容。",
      emptyDefault: "暂时还没有内容。",
      noMatchDefault: "当前筛选条件下没有匹配项。",
      resetFilters: "重置筛选",
      newItemsAvailable: (count) => `有 ${count} 条新内容`,
      scrollRegionAria: "可滚动区域",
    },
    searchForm: {
      label: "搜索",
      defaultPlaceholder: "搜索工具、博客、动态",
      submit: "搜索",
      clear: "清除搜索",
    },
    stamp: {
      unlabeled: "未标注",
      ringText: "已核实 · VERIFIED · SOURCES CHECKED · ",
      centerText: "已核实",
      ariaWithDate: (label) => `核实于 ${label}`,
      ariaUnlabeled: "核实：日期未标注",
    },
    aboutSeal: {
      ariaLabel: "EvoLocal Lab 本地实测印记",
      ringText: "EVOLOCAL LAB · 本地运行 · 来源核实 · ",
      centerText: "本地 AI",
      establishedText: "始于 2026",
    },
    markdown: {
      opensInNewTab: "（在新标签页打开）",
      referenceAria: (num) => `参考链接 ${num}`,
      previewAria: (alt) => (alt ? `图片预览：${alt}` : "图片预览"),
      previewFallback: "图片预览",
      fitWindowAria: "适应窗口大小",
      zoomInAria: "进一步放大图片",
      fitWindow: "适应窗口",
      zoomIn: "放大",
      closePreviewAria: "关闭图片预览",
      close: "关闭",
      zoomFigureAria: (alt) => (alt ? `放大预览：${alt}` : "放大预览图片"),
      zoomFigureFallback: "放大预览图片",
      clickToZoom: "点击放大",
    },
    docs: {
      outlineHeading: "本文小节",
      outlineNavAria: "本页大纲",
    },
    inferyardDownload: {
      githubReleases: "GitHub 发布页",
      githubReleasesTitle: "前往 GitHub 发布页下载",
      platformsAria: "InferYard Studio 各平台安装包",
      cliInstallLabel: "CLI 一键安装",
      copyCommand: "复制",
      copiedCommand: "已复制",
      downloadForPlatformTitle: (platform, version) =>
        `下载 InferYard Studio v${version}（${platform}）`,
      downloadForPlatformSr: (platform, version) => `（${platform}，v${version}）`,
      platformLinkTitle: (platform, version, assetName) =>
        `下载 InferYard Studio v${version} ${platform} 安装包（${assetName}）`,
    },
  },
};

export function getCommonMessages(locale: Locale = DEFAULT_LOCALE): CommonMessages {
  return COMMON_MESSAGES[locale];
}
