import type { Metadata } from "next";

import { AdminGate } from "@/components/admin/admin-gate";

export const metadata: Metadata = {
  title: { default: "管理后台", template: "%s · 管理后台" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <AdminGate>{children}</AdminGate>;
}
