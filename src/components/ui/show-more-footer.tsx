"use client";

import { useRef } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";

import { Button } from "./button";

interface ShowMoreCountProps {
  totalCount?: number | null;
  nextBatchCount?: number | null;
}

interface ShowMoreAsyncProps {
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

interface ShowMorePresentationProps {
  announcement?: string;
  locale?: Locale;
  className?: string;
}

export interface ShowMoreFooterProps
  extends ShowMoreCountProps,
    ShowMoreAsyncProps,
    ShowMorePresentationProps {
  shownCount: number;
  done: boolean;
  onLoadMore: () => void;
}

export function ShowMoreFooter({
  shownCount,
  totalCount,
  nextBatchCount,
  done,
  loading = false,
  error = null,
  onLoadMore,
  onRetry,
  announcement = "",
  locale = DEFAULT_LOCALE,
  className,
}: ShowMoreFooterProps) {
  const inflightRef = useRef(false);
  const t = getCommonMessages(locale).listContinuation;

  const handlePress = () => {
    if (loading || inflightRef.current || done) return;
    inflightRef.current = true;
    Promise.resolve(onLoadMore()).finally(() => {
      inflightRef.current = false;
    });
  };

  const buttonText = loading
    ? t.loadingMore
    : typeof nextBatchCount === "number" && nextBatchCount > 0
      ? t.showNMore(nextBatchCount)
      : t.showMore;

  const endText =
    typeof totalCount === "number" && totalCount > 0
      ? t.endOfListCount(totalCount)
      : shownCount > 0
        ? t.endOfListCount(shownCount)
        : t.endOfList;

  return (
    <div
      className={cn(
        "mt-rel-cluster flex flex-col items-center gap-rel-group pt-rel-tight",
        className,
      )}
    >
      {error && (
        <div
          role="alert"
          className="flex w-full flex-wrap items-center justify-between gap-rel-group border border-red bg-red-tint px-inset-nested py-inset-control-y text-sm text-red"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="outline"
            size="md"
            className="min-h-11 border-red text-red hover:bg-red hover:text-paper"
            onClick={onRetry ?? handlePress}
          >
            {t.tryAgain}
          </Button>
        </div>
      )}

      {!done && !error && (
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={loading}
          aria-busy={loading || undefined}
          onClick={handlePress}
          className="min-h-11 min-w-44"
        >
          {buttonText}
        </Button>
      )}

      {done && shownCount > 0 && !error && (
        <p className="font-mono text-xs tabular-nums text-ink-3">{endText}</p>
      )}

      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
