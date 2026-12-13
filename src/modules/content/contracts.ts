export const TOOL_CATEGORIES = [
  {
    id: "inference",
    label: "推理引擎与运行时",
    en: "Inference runtimes",
    summary: "在本机加载并运行模型的底层引擎：llama.cpp、Ollama、vLLM、MLX 等。",
  },
  {
    id: "chat",
    label: "聊天客户端",
    en: "Chat clients",
    summary: "连到本地模型的对话界面，含桌面应用与自托管的 Web 界面。",
  },
  {
    id: "rag",
    label: "知识库与 RAG",
    en: "RAG & knowledge bases",
    summary: "把本地文档接进模型的检索增强方案，从个人知识库到工作流平台。",
  },
  {
    id: "agent",
    label: "Agent 与编程助手",
    en: "Agents & coding tools",
    summary: "由本地模型驱动的自主代理、编码助手与补全工具。",
  },
  {
    id: "image",
    label: "图像生成",
    en: "Image generation",
    summary: "本地文生图与图像编辑的工具链：节点式工作台、桌面应用与插件。",
  },
  {
    id: "av",
    label: "音频与视频",
    en: "Audio & video",
    summary: "本地语音识别、语音合成、声音克隆，以及视频生成。",
  },
  {
    id: "models",
    label: "开源模型",
    en: "Open models",
    summary: "适合本地部署的开源与开放权重模型家族。",
  },
  {
    id: "resources",
    label: "资源与工具",
    en: "Resources",
    summary: "找模型、看跑分、估算显存、系统学习的站点与工具。",
  },
] as const;

export const TOOL_CATEGORY_IDS = TOOL_CATEGORIES.map((c) => c.id) as [
  (typeof TOOL_CATEGORIES)[number]["id"],
  ...(typeof TOOL_CATEGORIES)[number]["id"][],
];

export const TOOL_CATEGORY_BY_ID = Object.fromEntries(
  TOOL_CATEGORIES.map((c) => [c.id, c]),
) as Record<(typeof TOOL_CATEGORIES)[number]["id"], (typeof TOOL_CATEGORIES)[number]>;

export type ToolCategoryId = (typeof TOOL_CATEGORIES)[number]["id"];
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export function toolCategory(id: string): ToolCategory | { id: string; label: string; en: string; summary: string } {
  return TOOL_CATEGORY_BY_ID[id as ToolCategoryId] ?? { id, label: id, en: id, summary: "" };
}

export const TOPIC_SLUGS = [
  "getting-started",
  "inference-engines",
  "quantization-formats",
  "hardware-guide",
  "local-rag",
  "local-coding-agents",
  "local-image-generation",
  "local-speech",
] as const;

export type TopicSlug = (typeof TOPIC_SLUGS)[number];

export const PLATFORMS = ["macos", "windows", "linux", "docker", "ios", "android", "web"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABELS: Record<Platform, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
  docker: "Docker",
  ios: "iOS",
  android: "Android",
  web: "Web",
};

export const HARDWARE_TIERS = ["cpu", "gpu", "high-end", "none"] as const;
export type HardwareTier = (typeof HARDWARE_TIERS)[number];
export const HARDWARE_LABELS: Record<HardwareTier, string> = {
  cpu: "CPU 即可",
  gpu: "需要独立显卡",
  "high-end": "需要高端设备",
  none: "不涉及本地算力",
};
export const HARDWARE_HINTS: Record<HardwareTier, string> = {
  cpu: "没有显卡也能跑，只是小模型、慢一些",
  gpu: "有独立显卡或大统一内存体验才好",
  "high-end": "需要大显存、高端显卡或顶级芯片",
  none: "本身不在本地运行模型",
};

export const PRICING_MODELS = ["open", "free", "freemium", "paid"] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];
export const PRICING_LABELS: Record<PricingModel, string> = {
  open: "开源免费",
  free: "免费",
  freemium: "免费 + 付费",
  paid: "付费",
};

export const FEED_ITEM_TYPES = [
  "release",
  "blog",
  "paper",
  "news",
  "discussion",
  "video",
  "repo",
] as const;
export type FeedItemType = (typeof FEED_ITEM_TYPES)[number];
export const FEED_ITEM_TYPE_LABELS: Record<FeedItemType, string> = {
  release: "版本发布",
  blog: "博客文章",
  paper: "论文",
  news: "资讯",
  discussion: "社区讨论",
  video: "视频",
  repo: "项目",
};

export const FEED_ITEM_STATUSES = ["pending", "approved", "rejected", "archived"] as const;
export type FeedItemStatus = (typeof FEED_ITEM_STATUSES)[number];
export const FEED_ITEM_STATUS_LABELS: Record<FeedItemStatus, string> = {
  pending: "待审",
  approved: "已发布",
  rejected: "已拒绝",
  archived: "已归档",
};

export const SOURCE_TYPES = ["rss", "github_releases", "hn_query", "arxiv_query"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  rss: "RSS / Atom",
  github_releases: "GitHub Releases",
  hn_query: "Hacker News 检索",
  arxiv_query: "arXiv 检索",
};

export const SOURCE_TRUST_LEVELS = ["official", "editorial", "community"] as const;
export type SourceTrust = (typeof SOURCE_TRUST_LEVELS)[number];
export const SOURCE_TRUST_LABELS: Record<SourceTrust, string> = {
  official: "官方",
  editorial: "独立博客",
  community: "社区 / 检索",
};

export const FEED_SORTS = ["latest", "score"] as const;

export const TOOL_SORTS = ["recommended", "popular", "newest"] as const;

export const PAGE_SIZE = { tools: 24, feed: 24, searchItems: 12 } as const;
export const SEARCH_LIMITS = { tools: 8, topics: 4, posts: 6 } as const;
