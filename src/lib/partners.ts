import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export type PartnerLogoTone = "normal" | "dark" | "deep-color" | "steel-blue";
export type PartnerLogoKind = "lockup" | "icon-wordmark";
export type PartnerLogoScale = "tall" | "medium" | "wide" | "ultra-wide";

export interface PartnerCommunity {
  readonly slug: string;
  readonly name: string;
  readonly url: string;
  readonly logoSrc: string;
  readonly logoWidth: number;
  readonly logoHeight: number;
  readonly logoTone: PartnerLogoTone;
  readonly logoKind: PartnerLogoKind;
  readonly logoScale: PartnerLogoScale;
  readonly wordmarkText?: string;
}

export interface PartnerCommunitiesCopy {
  readonly heading: string;
  readonly listAriaLabel: string;
}

interface PartnerCommunityEntry {
  readonly slug: string;
  readonly name: Record<Locale, string>;
  readonly url: string;
  readonly logoSrc: string;
  readonly logoWidth: number;
  readonly logoHeight: number;
  readonly logoTone: PartnerLogoTone;
  readonly logoKind: PartnerLogoKind;
  readonly logoScale: PartnerLogoScale;
  readonly wordmarkText?: string;
}

const PARTNER_COMMUNITY_ENTRIES: readonly PartnerCommunityEntry[] = [
  {
    slug: "kaiyuanshe",
    name: {
      zh: "开源社",
      en: "KAIYUANSHE",
    },
    url: "https://kaiyuanshe.cn/",
    logoSrc: "/images/partners/kaiyuanshe.png",
    logoWidth: 475,
    logoHeight: 160,
    logoTone: "steel-blue",
    logoKind: "lockup",
    logoScale: "medium",
  },
  {
    slug: "chance-foundation",
    name: {
      zh: "天工开物开源基金会",
      en: "Chance Open Source Foundation",
    },
    url: "https://chancefoundation.org.cn/",
    logoSrc: "/images/partners/chance-foundation.png",
    logoWidth: 256,
    logoHeight: 118,
    logoTone: "deep-color",
    logoKind: "lockup",
    logoScale: "tall",
  },
  {
    slug: "gcc",
    name: {
      zh: "GCC",
      en: "GCC",
    },
    url: "https://www.gccofficial.org/",
    logoSrc: "/images/partners/gcc.png",
    logoWidth: 296,
    logoHeight: 69,
    logoTone: "dark",
    logoKind: "lockup",
    logoScale: "wide",
  },
  {
    slug: "opendigger",
    name: {
      zh: "OpenDigger",
      en: "OpenDigger",
    },
    url: "https://open-digger.cn/",
    logoSrc: "/images/partners/opendigger.png",
    logoWidth: 256,
    logoHeight: 256,
    logoTone: "normal",
    logoKind: "icon-wordmark",
    logoScale: "medium",
    wordmarkText: "OpenDigger",
  },
  {
    slug: "openshare",
    name: {
      zh: "OpenShare",
      en: "OpenShare",
    },
    url: "https://open-share.com/",
    logoSrc: "/images/partners/openshare.png",
    logoWidth: 812,
    logoHeight: 160,
    logoTone: "normal",
    logoKind: "lockup",
    logoScale: "ultra-wide",
  },
];

const PARTNER_COPY_BY_LOCALE: Record<Locale, PartnerCommunitiesCopy> = {
  en: {
    heading: "Partner Communities",
    listAriaLabel: "Partner open-source communities",
  },
  zh: {
    heading: "合作社区",
    listAriaLabel: "合作开源社区列表",
  },
};

export function getPartnerCommunities(locale: Locale = DEFAULT_LOCALE): readonly PartnerCommunity[] {
  return PARTNER_COMMUNITY_ENTRIES.map((entry) => ({
    slug: entry.slug,
    name: entry.name[locale],
    url: entry.url,
    logoSrc: entry.logoSrc,
    logoWidth: entry.logoWidth,
    logoHeight: entry.logoHeight,
    logoTone: entry.logoTone,
    logoKind: entry.logoKind,
    logoScale: entry.logoScale,
    wordmarkText: entry.wordmarkText,
  }));
}

export function getPartnerCommunitiesCopy(locale: Locale = DEFAULT_LOCALE): PartnerCommunitiesCopy {
  return PARTNER_COPY_BY_LOCALE[locale];
}
