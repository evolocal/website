import type { Metadata } from "next";

import { buildSearchMetadata, SearchPageView } from "@/views/search-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildSearchMetadata("en");
}

export default function SearchPage() {
  return <SearchPageView locale="en" />;
}
