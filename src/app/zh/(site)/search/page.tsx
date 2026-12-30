import type { Metadata } from "next";

import { buildSearchMetadata, SearchPageView } from "@/views/search-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildSearchMetadata("zh");
}

export default function ZhSearchPage() {
  return <SearchPageView locale="zh" />;
}
