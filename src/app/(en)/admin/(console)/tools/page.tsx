import { Suspense } from "react";
import type { Metadata } from "next";

import { ToolsView } from "@/components/admin/views/tools-view";

export const metadata: Metadata = { title: "工具目录" };

export default function AdminToolsPage() {
  return (
    <Suspense fallback={<div className="border border-rule p-6 font-mono text-xs text-ink-3">加载工具目录...</div>}>
      <ToolsView />
    </Suspense>
  );
}
