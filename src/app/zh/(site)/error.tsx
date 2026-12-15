"use client";

import { ErrorContent } from "@/components/site/error-content";
import { getCommonMessages } from "@/lib/i18n/messages/common";

export default function ZhSiteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page-container">
      <ErrorContent message={getCommonMessages("zh").error.defaultServerMessage} onRetry={reset} locale="zh" />
    </div>
  );
}
