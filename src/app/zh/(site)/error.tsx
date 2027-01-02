"use client";

import { SiteErrorBoundary } from "@/components/site/site-error-boundary";

export default function SiteError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SiteErrorBoundary {...props} boundary="site-zh" locale="zh" />;
}
