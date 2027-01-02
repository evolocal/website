import { Suspense } from "react";
import type { Metadata } from "next";

import { SourcesView } from "@/components/admin/views/sources-view";

export const metadata: Metadata = { title: "抓取来源" };

export default function AdminSourcesPage() {
  return (
    <Suspense fallback={<div className="border border-rule p-6 font-mono text-xs text-ink-3">加载来源列表...</div>}>
      <SourcesView />
    </Suspense>
  );
}
