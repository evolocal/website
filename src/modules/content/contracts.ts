import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export const TOOL_CATEGORIES = [
  {
    id: "inference",
    label: "推理引擎与运行时",
    en: "Inference runtimes",
    summary: "在本机加载并运行模型的底层引擎：llama.cpp、Ollama、vLLM、MLX 等。",
    summaryEn: "Engines that load and run models locally: llama.cpp, Ollama, vLLM, MLX, and more.",
  },
  {
    id: "chat",
    label: "聊天客户端",
    en: "Chat clients",
    summary: "连到本地模型的对话界面，含桌面应用与自托管的 Web 界面。",
    summaryEn: "Chat interfaces connected to local models, including desktop apps and self-hosted web UIs.",
  },
  {
    id: "rag",
    label: "知识库与 RAG",
    en: "RAG & knowledge bases",
    summary: "把本地文档接进模型的检索增强方案，从个人知识库到工作流平台。",
    summaryEn: "Retrieval-augmented tools connecting local documents to models, from personal wikis to workflow platforms.",
  },
  {
    id: "agent",
    label: "Agent 与编程助手",
    en: "Agents & coding tools",
    summary: "由本地模型驱动的自主代理、编码助手与补全工具。",
    summaryEn: "Autonomous agents, coding assistants, and autocomplete extensions powered by local models.",
  },
  {
    id: "image",
    label: "图像生成",
    en: "Image generation",
    summary: "本地文生图与图像编辑的工具链：节点式工作台、桌面应用与插件。",
    summaryEn: "Local image generation and editing toolchains: node-based studios, desktop apps, and plugins.",
  },
  {
    id: "av",
    label: "音频与视频",
    en: "Audio & video",
    summary: "本地语音识别、语音合成、声音克隆，以及视频生成。",
    summaryEn: "Local speech-to-text, text-to-speech, voice cloning, and video generation.",
  },
  {
    id: "models",
    label: "开源模型",
    en: "Open models",
    summary: "适合本地部署的开源与开放权重模型家族。",
    summaryEn: "Open-source and open-weight model families well-suited for local deployment.",
  },
  {
    id: "resources",
    label: "资源与工具",
    en: "Resources",
    summary: "找模型、看跑分、估算显存、系统学习的站点与工具。",
    summaryEn: "Sites and utilities for finding models, comparing benchmarks, estimating VRAM, and learning.",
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

export function toolCategory(
  id: string,
  locale: Locale = DEFAULT_LOCALE,
): { id: string; label: string; en: string; summary: string } {
  const found = TOOL_CATEGORY_BY_ID[id as ToolCategoryId];
  if (!found) return { id, label: id, en: id, summary: "" };
  return {
    id: found.id,
    label: locale === "zh" ? found.label : found.en,
    en: found.en,
    summary: locale === "zh" ? found.summary : found.summaryEn,
  };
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
export const HARDWARE_LABELS_EN: Record<HardwareTier, string> = {
  cpu: "CPU ready",
  gpu: "GPU recommended",
  "high-end": "High-end hardware",
  none: "No local compute",
};
export const HARDWARE_HINTS: Record<HardwareTier, string> = {
  cpu: "没有显卡也能跑，只是小模型、慢一些",
  gpu: "有独立显卡或大统一内存体验才好",
  "high-end": "需要大显存、高端显卡或顶级芯片",
  none: "本身不在本地运行模型",
};
export const HARDWARE_HINTS_EN: Record<HardwareTier, string> = {
  cpu: "Runs without a GPU, best for small models at lower speeds",
  gpu: "Works best with a discrete GPU or generous unified memory",
  "high-end": "Requires large VRAM, flagship GPUs, or workstation silicon",
  none: "Does not run model inference locally itself",
};

export function getHardwareLabel(tier: HardwareTier, locale: Locale = DEFAULT_LOCALE): string {
  return locale === "zh" ? HARDWARE_LABELS[tier] : HARDWARE_LABELS_EN[tier];
}

export function getHardwareHint(tier: HardwareTier, locale: Locale = DEFAULT_LOCALE): string {
  return locale === "zh" ? HARDWARE_HINTS[tier] : HARDWARE_HINTS_EN[tier];
}

export const PRICING_MODELS = ["open", "free", "freemium", "paid"] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];
export const PRICING_LABELS: Record<PricingModel, string> = {
  open: "开源免费",
  free: "免费",
  freemium: "免费 + 付费",
  paid: "付费",
};
export const PRICING_LABELS_EN: Record<PricingModel, string> = {
  open: "Open source",
  free: "Free",
  freemium: "Freemium",
  paid: "Paid",
};

export function getPricingLabel(pricing: PricingModel, locale: Locale = DEFAULT_LOCALE): string {
  return locale === "zh" ? PRICING_LABELS[pricing] : PRICING_LABELS_EN[pricing];
}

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
export const FEED_ITEM_TYPE_LABELS_EN: Record<FeedItemType, string> = {
  release: "Release",
  blog: "Blog",
  paper: "Paper",
  news: "News",
  discussion: "Discussion",
  video: "Video",
  repo: "Repo",
};

export function getFeedItemTypeLabel(type: FeedItemType, locale: Locale = DEFAULT_LOCALE): string {
  return locale === "zh" ? FEED_ITEM_TYPE_LABELS[type] : FEED_ITEM_TYPE_LABELS_EN[type];
}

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
export const SOURCE_TRUST_LABELS_EN: Record<SourceTrust, string> = {
  official: "Official",
  editorial: "Editorial",
  community: "Community",
};

export function getSourceTrustLabel(trust: SourceTrust, locale: Locale = DEFAULT_LOCALE): string {
  return locale === "zh" ? SOURCE_TRUST_LABELS[trust] : SOURCE_TRUST_LABELS_EN[trust];
}

const SOURCE_NAME_EN_MAP: Record<string, string> = {
  "Ollama 博客": "Ollama Blog",
  "Qwen 官方博客": "Qwen Official Blog",
  "LM Studio 博客": "LM Studio Blog",
  "Apple 机器学习研究": "Apple Machine Learning Research",
  "ComfyUI 博客": "ComfyUI Blog",
  "Hugging Face 博客": "Hugging Face Blog",
  "宝玉的分享": "Baoyu's Blog",
  "Hacker News：local LLM": "Hacker News: local LLM",
  "Hacker News：ollama": "Hacker News: ollama",
  "Hacker News：llama.cpp": "Hacker News: llama.cpp",
  "Hacker News：local AI": "Hacker News: local AI",
  "Hacker News：self-hosted LLM": "Hacker News: self-hosted LLM",
  "arXiv：本地大模型": "arXiv: Local LLMs",
  "arXiv：端侧语言模型": "arXiv: On-device LMs",
  "arXiv：大模型量化": "arXiv: LLM Quantization",
};

export function localizeSourceName(name: string, locale: Locale = DEFAULT_LOCALE): string {
  if (locale === "zh") return name;
  return SOURCE_NAME_EN_MAP[name] ?? name;
}

export const FEED_SORTS = ["latest", "score"] as const;

export const TOOL_SORTS = ["recommended", "popular", "newest"] as const;

export const PAGE_SIZE = { tools: 24, feed: 24, searchItems: 12 } as const;
export const SEARCH_LIMITS = { tools: 8, posts: 6 } as const;
