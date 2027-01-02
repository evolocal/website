import { Suspense } from "react";
import type { Metadata } from "next";

import { BenchmarksView } from "@/components/admin/views/benchmarks-view";

export const metadata: Metadata = { title: "测评审核" };

export default function AdminBenchmarksPage() {
  return (
    <Suspense fallback={<div className="border border-rule p-6 font-mono text-xs text-ink-3">加载测评审核...</div>}>
      <BenchmarksView />
    </Suspense>
  );
}
