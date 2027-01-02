import { Suspense } from "react";
import type { Metadata } from "next";

import { QueueView } from "@/components/admin/views/queue-view";

export const metadata: Metadata = { title: "待审池" };

export default function AdminQueuePage() {
  return (
    <Suspense fallback={<div className="border border-rule p-6 font-mono text-xs text-ink-3">加载待审池...</div>}>
      <QueueView />
    </Suspense>
  );
}
