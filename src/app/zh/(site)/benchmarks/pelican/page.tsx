import type { Metadata } from "next";

import { buildPelicanMetadata, PelicanPageView } from "@/views/pelican-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildPelicanMetadata("zh");
}

export default function ZhPelicanBenchmarksPage() {
  return <PelicanPageView locale="zh" />;
}
