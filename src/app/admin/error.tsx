"use client";

import { useEffect } from "react";

import { ErrorContent } from "@/components/site/error-content";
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
      digest: error.digest ?? null,
      error: serializeError(error),
    });
  }, [error]);

  return (
    <div className="page-container">
      <ErrorContent message="服务器在生成这一页时出了错，你的数据没有被改动。" onRetry={reset} />
    </div>
  );
}
