import type { ReactNode } from "react";

import "@/components/docs/docs-layout.css";
import "@/components/docs/docs-mobile-and-end.css";

export default function TopicsLayout({ children }: { children: ReactNode }) {
  return <div className="docs-route">{children}</div>;
}
