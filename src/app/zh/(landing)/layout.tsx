import type { ReactNode } from "react";

import "@/components/effect/effect.css";
import "@/app/(landing)/landing.css";

export default function ZhLandingLayout({ children }: { children: ReactNode }) {
  return <div className="vantage-root">{children}</div>;
}
