import type { Metadata } from "next";

import { buildHomeMetadata, HomePageView } from "@/views/home-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildHomeMetadata("zh");
}

export default function ZhHomePage() {
  return <HomePageView locale="zh" />;
}
