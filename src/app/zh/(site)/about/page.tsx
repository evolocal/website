import type { Metadata } from "next";

import { AboutPageView, buildAboutMetadata } from "@/views/about-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildAboutMetadata("zh");
}

export default function ZhAboutPage() {
  return <AboutPageView locale="zh" />;
}
