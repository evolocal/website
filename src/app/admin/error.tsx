"use client";

import { useEffect } from "react";

import { ErrorContent } from "@/components/site/error-content";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { createLogger, serializeError } from "@/lib/logger";

const logger = createLogger("ui:error-boundary", { boundary: "admin" });

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error("error_boundary_triggered", {
      locale: "zh",
      digest: error.digest ?? null,
      error: serializeError(error),
    });
  }, [error]);

  return (
    <div className="page-container">
      <ErrorContent
        message={getCommonMessages("zh").error.defaultServerMessage}
        onRetry={reset}
        locale="zh"
      />
    </div>
  );
}
