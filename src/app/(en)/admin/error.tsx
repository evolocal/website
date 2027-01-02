"use client";

import { SiteErrorBoundary } from "@/components/site/site-error-boundary";

export default function AdminError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SiteErrorBoundary {...props} boundary="admin" locale="zh" />;
}
