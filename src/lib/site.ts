import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

const rawUrl = process.env.SITE_URL ?? "http://localhost:3000";

export const SITE_URL = rawUrl.replace(/\/+$/, "");
export const INFERYARD_REPO_URL = "https://github.com/evolocal/inferyard";
export const INFERYARD_DOWNLOAD_URL = `${INFERYARD_REPO_URL}/releases/latest`;
export const INFERYARD_RELEASE_MANIFEST_URL = "https://updates.evolocal.ai/latest.json";
export const INFERYARD_GITHUB_RELEASE_API_URL =
  "https://api.github.com/repos/evolocal/inferyard/releases/latest";
export const INFERYARD_INSTALL_COMMAND = "curl -fsSL https://updates.evolocal.ai/install.sh | sh";
export const DEFAULT_CATALOG_BUNDLE_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
export const DEFAULT_CATALOG_META_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog-meta.json";

type SiteSocialChannel = "x" | "github" | "youtube";
type SiteModelHub = "huggingface" | "modelscope";
export type SiteSocialPlatform = SiteSocialChannel | SiteModelHub;

export interface SiteSocialLink {
  id: SiteSocialPlatform;
  label: string;
  href: string;
  handle: string;
}

export const SITE_X_HANDLE = "@EvoLocalLab";

export const SITE_SOCIAL_LINKS: readonly SiteSocialLink[] = [
  {
    id: "x",
    label: "X",
    href: "https://x.com/EvoLocalLab",
    handle: SITE_X_HANDLE,
  },
  {
    id: "github",
    label: "GitHub",
    href: "https://github.com/evolocal",
    handle: "evolocal",
  },
  {
    id: "youtube",
    label: "YouTube",
    href: "https://www.youtube.com/@evolocal-ai",
    handle: "@evolocal-ai",
  },
  {
    id: "huggingface",
    label: "Hugging Face",
    href: "https://huggingface.co/evolocal",
    handle: "evolocal",
  },
  {
    id: "modelscope",
    label: "ModelScope",
    href: "https://www.modelscope.cn/organization/EvoLocal",
    handle: "EvoLocal",
  },
] as const;

export const SITE_SAME_AS_URLS: readonly string[] = [
  ...SITE_SOCIAL_LINKS.map((item) => item.href),
  "https://github.com/evolocal/website",
];

export interface SiteMetaCopy {
  name: string;
  title: string;
  description: string;
  repoUrl: string;
  issuesUrl: string;
  communityUrl: string;
}

const SITE_BY_LOCALE: Record<Locale, SiteMetaCopy> = {
  en: {
    name: "EvoLocal Lab",
    title: "Local AI Community",
    description:
      "EvoLocal Lab is a community for running AI locally. Explore verified tools, compare real-world model benchmarks across hardware, and follow open-source local AI updates.",
    repoUrl: "https://github.com/evolocal/website",
    issuesUrl: "https://github.com/evolocal/website/issues",
    communityUrl: "https://github.com/evolocal",
  },
  zh: {
    name: "EvoLocal Lab",
    title: "本地 AI 社区",
    description:
      "EvoLocal Lab 是一个本地 AI 社区。在这里挑选工具，对比不同设备上的模型表现，跟进开源项目动态。",
    repoUrl: "https://github.com/evolocal/website",
    issuesUrl: "https://github.com/evolocal/website/issues",
    communityUrl: "https://github.com/evolocal",
  },
};

export function getSiteMeta(locale: Locale = DEFAULT_LOCALE): SiteMetaCopy {
  return SITE_BY_LOCALE[locale];
}

export const SITE = SITE_BY_LOCALE.en;

export const SHARE_CARD_IMAGE_URL = "/images/brand/evolocal-avatar-light.png";

export function shareCardImages() {
  return [{ url: SHARE_CARD_IMAGE_URL, width: 1024, height: 1024, alt: "EvoLocal Lab" }];
}
