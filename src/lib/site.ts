const rawUrl = process.env.SITE_URL ?? "http://localhost:3000";

export const SITE_URL = rawUrl.replace(/\/+$/, "");
export const INFERYARD_REPO_URL = "https://github.com/sunny0826/inferyard";

export const SITE = {
  name: "Local AI Club",
  title: "本地 AI 的内容、技术方案与应用目录",
  description:
    "只做本地 AI（Local AI）这一个方向：经过核实的工具目录、讲清取舍的技术方案专题，以及来自白名单来源的最新动态。",
  repoUrl: "https://github.com/local-ai-club/website",
  issuesUrl: "https://github.com/local-ai-club/website/issues",
  communityUrl: "https://github.com/local-ai-club",
} as const;
