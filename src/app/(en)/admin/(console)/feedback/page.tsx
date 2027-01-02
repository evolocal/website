import { Suspense } from "react";
import type { Metadata } from "next";

import { FeedbackView } from "@/components/admin/views/feedback-view";

export const metadata: Metadata = { title: "用户反馈" };

export default function AdminFeedbackPage() {
  return (
    <Suspense
      fallback={
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">加载用户反馈...</div>
      }
    >
      <FeedbackView />
    </Suspense>
  );
}
