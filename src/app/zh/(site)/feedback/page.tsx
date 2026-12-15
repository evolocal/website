import type { Metadata } from "next";

import { buildFeedbackMetadata, FeedbackPageView } from "@/views/feedback-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildFeedbackMetadata("zh");
}

export default function ZhFeedbackPage() {
  return <FeedbackPageView locale="zh" />;
}
