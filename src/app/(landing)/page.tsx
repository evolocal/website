import type { Metadata } from "next";

import { LandingEntries } from "@/components/landing/landing-entries";
import { LandingHero } from "@/components/landing/landing-hero";
import { HardwareComparison } from "@/components/landing/landing-sections";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { JsonLd } from "@/components/ui/json-ld";
import { SITE, SITE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const description =
    "EvoLocal Lab 是面向中文实践者的本地 AI 社区，共享开源工具目录、技术方案拆解与一线版本动态。";

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      absolute: `${SITE.name} · 把 AI 跑在自己的设备上`,
    },
    description,
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      locale: "zh_CN",
      siteName: SITE.name,
      url: `${SITE_URL}/`,
      title: `${SITE.name} · 把 AI 跑在自己的设备上`,
      description,
    },
  };
}

export default function HomePage() {
  const siteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE.name,
    url: `${SITE_URL}/`,
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/search?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <>
      <JsonLd data={siteLd} />
      <a className="v-skip" href="#landing-main">
        跳到正文
      </a>
      <SiteHeader />

      <main id="landing-main">
        <LandingHero />
        <LandingEntries />
        <HardwareComparison />
      </main>

      <SiteFooter />
    </>
  );
}
