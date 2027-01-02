import type { ReactNode } from "react";

import "@/components/landing/landing.css";

export function LandingShellLayout({ children }: { children: ReactNode }) {
  return <div className="vantage-root">{children}</div>;
}
