import type { Metadata } from "next";

import { buildFeedbackMetadata, FeedbackPageView } from "@/views/feedback-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildFeedbackMetadata("en");
}

export default function FeedbackPage() {
  return <FeedbackPageView locale="en" />;
}
