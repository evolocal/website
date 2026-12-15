const rawUrl = process.env.SITE_URL ?? "http://localhost:3000";

export const SITE_URL = rawUrl.replace(/\/+$/, "");
export const INFERYARD_REPO_URL = "https://github.com/evolocal/inferyard";
export const INFERYARD_DOWNLOAD_URL = `${INFERYARD_REPO_URL}/releases/latest`;

export const SITE = {
  name: "EvoLocal Lab",
  title: "本地 AI 社区",
  description:
    "EvoLocal Lab 是一个本地 AI 社区。在这里挑选工具，对比不同设备上的模型表现，跟进开源项目动态。",
  repoUrl: "https://github.com/evolocal/website",
  issuesUrl: "https://github.com/evolocal/website/issues",
  communityUrl: "https://github.com/evolocal",
} as const;
