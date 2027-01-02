"use client";

import { SiteErrorBoundary } from "@/components/site/site-error-boundary";

export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SiteErrorBoundary {...props} boundary="root" withChrome />;
}
