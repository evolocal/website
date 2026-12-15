import type { Metadata } from "next";

import { buildFeedMetadata, FeedPageView } from "@/views/feed-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildFeedMetadata("en");
}

export default function FeedPage({ searchParams }: PageProps<"/feed">) {
  return <FeedPageView searchParams={searchParams} locale="en" />;
}
