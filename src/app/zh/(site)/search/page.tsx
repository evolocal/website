import type { Metadata } from "next";

import { buildSearchMetadata, SearchPageView } from "@/views/search-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildSearchMetadata("zh");
}

export default function ZhSearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <SearchPageView searchParams={searchParams} locale="zh" />;
}
