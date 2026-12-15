import type { Locale } from "@/lib/i18n/config";

export interface BlogMessages {
  metaTitle: string;
  metaDescription: (siteName: string) => string;
  notFoundTitle: string;
  headingTitle: string;
  headingNote: (count: number) => string;
  subscribeRss: string;
  emptyTitle: string;
  emptyLeadBefore: string;
  emptyLeadMiddle: string;
  emptyLeadAfter: string;
  tagsAria: string;
  readArticle: string;
  morePosts: string;
  morePostsCount: (count: number) => string;
  readingTime: (mins: number) => string;
  breadcrumbAria: string;
  kicker: string;
  metaAria: string;
  metaAuthor: string;
  metaPublished: string;
  metaUpdated: string;
  metaReading: string;
  backToList: string;
  subscribeRssWithPath: (path: string) => string;
  pagerAria: string;
  olderPost: string;
  newerPost: string;
  authorWebsiteLabel: string;
  authorCardAria: string;
  authorSocialAria: string;
}

export const BLOG_MESSAGES: Record<Locale, BlogMessages> = {
  en: {
    metaTitle: "Blog",
    metaDescription: (siteName) =>
      `Original articles from ${siteName} on local AI hardware limits, quantization, inference engines, and practical tuning.`,
    notFoundTitle: "Article not found",
    headingTitle: "Blog",
    headingNote: (count) => `Original essays · ${count} ${count === 1 ? "post" : "posts"}`,
    subscribeRss: "Blog RSS",
    emptyTitle: "No published blog posts yet",
    emptyLeadBefore: "In the meantime, explore ",
    emptyLeadMiddle: " or ",
    emptyLeadAfter: ".",
    tagsAria: "Article tags",
    readArticle: "Read article",
    morePosts: "More Posts",
    morePostsCount: (count) => `${count} ${count === 1 ? "post" : "posts"}`,
    readingTime: (mins) => `${mins} min read`,
    breadcrumbAria: "Breadcrumb",
    kicker: "ORIGINAL ESSAY",
    metaAria: "Article details",
    metaAuthor: "Author",
    metaPublished: "Published",
    metaUpdated: "Updated",
    metaReading: "Read time",
    backToList: "Back to Blog",
    subscribeRssWithPath: (path) => `Subscribe Blog RSS · ${path}`,
    pagerAria: "Article navigation",
    olderPost: "Previous",
    newerPost: "Next",
    authorWebsiteLabel: "Website",
    authorCardAria: "About the author",
    authorSocialAria: "Author links",
  },
  zh: {
    metaTitle: "博客",
    metaDescription: (siteName) =>
      `${siteName} 独家原创博客：围绕本地 AI 的硬件边界、量化、推理引擎与实战拆解。`,
    notFoundTitle: "没有找到这篇文章",
    headingTitle: "博客",
    headingNote: (count) => `本站独家原创 · 共 ${count} 篇`,
    subscribeRss: "订阅博客 RSS",
    emptyTitle: "暂时还没有已发布的博客文章",
    emptyLeadBefore: "可以先浏览 ",
    emptyLeadMiddle: " 或 ",
    emptyLeadAfter: "。",
    tagsAria: "文章标签",
    readArticle: "阅读全文",
    morePosts: "更多文章",
    morePostsCount: (count) => `共 ${count} 篇`,
    readingTime: (mins) => `约 ${mins} 分钟`,
    breadcrumbAria: "面包屑",
    kicker: "原创博客",
    metaAria: "文章信息",
    metaAuthor: "作者",
    metaPublished: "发布",
    metaUpdated: "更新",
    metaReading: "阅读",
    backToList: "返回博客列表",
    subscribeRssWithPath: (path) => `订阅博客 RSS · ${path}`,
    pagerAria: "文章导航",
    olderPost: "上一篇",
    newerPost: "下一篇",
    authorWebsiteLabel: "主页",
    authorCardAria: "作者介绍",
    authorSocialAria: "作者社交账号",
  },
};
