import type { Metadata } from "next";

import { RunsView } from "@/components/admin/views/runs-view";

export const metadata: Metadata = { title: "抓取记录" };

export default function AdminRunsPage() {
  return <RunsView />;
}
