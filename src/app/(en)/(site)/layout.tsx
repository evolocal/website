import type { ReactNode } from "react";

import { SiteShellLayout } from "@/views/site-shell";

export default function SiteLayout({ children }: { children: ReactNode }) {
  return <SiteShellLayout locale="en">{children}</SiteShellLayout>;
}
