import type { Metadata } from "next";

import { buildFeedMetadata, FeedPageView } from "@/views/feed-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildFeedMetadata("zh");
}

export default function ZhFeedPage() {
  return <FeedPageView locale="zh" />;
}
