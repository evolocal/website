import type { Metadata } from "next";

import { buildMeMetadata, MePageView } from "@/views/me-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildMeMetadata("zh");
}

export default function ZhMePage() {
  return <MePageView locale="zh" />;
}
