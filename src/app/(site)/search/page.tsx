import type { Metadata } from "next";

import { buildSearchMetadata, SearchPageView } from "@/views/search-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildSearchMetadata("en");
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return <SearchPageView searchParams={searchParams} locale="en" />;
}
