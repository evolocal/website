"use client";

import type { ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { useOnlineStatus } from "@/lib/use-online-status";
import { cn } from "@/lib/utils";

import { Button } from "./button";

export function OfflineNotice({
  locale = DEFAULT_LOCALE,
  className,
}: {
  locale?: Locale;
  className?: string;
}) {
  const online = useOnlineStatus();
  if (online) return null;
  const t = getCommonMessages(locale).listContinuation;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "border border-amber bg-surface-subtle px-inset-nested py-inset-control-y font-mono text-xs text-amber",
        className,
      )}
    >
      {t.offlineNotice}
    </div>
  );
}

export function ListErrorStrip({
  message,
  onRetry,
  locale = DEFAULT_LOCALE,
  className,
}: {
  message: string;
  onRetry?: () => void;
  locale?: Locale;
  className?: string;
}) {
  const t = getCommonMessages(locale).listContinuation;
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center justify-between gap-rel-group border border-red bg-red-tint px-inset-nested py-inset-control-y text-sm text-red",
        className,
      )}
    >
      <span>{message}</span>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="md"
          onClick={onRetry}
          className="min-h-11 border-red text-red hover:bg-red hover:text-paper"
        >
          {t.tryAgain}
        </Button>
      )}
    </div>
  );
}

interface ListEmptyStateReset {
  onReset?: () => void;
  resetHref?: string;
  resetLabel?: string;
}

interface ListEmptyStateDisplay {
  message?: string;
  action?: ReactNode;
  locale?: Locale;
}

interface ListEmptyStateStyle {
  className?: string;
}

export type ListEmptyStateProps = {
  kind: "empty" | "no-match";
} & ListEmptyStateReset &
  ListEmptyStateDisplay &
  ListEmptyStateStyle;

export function ListEmptyState({
  kind,
  message,
  onReset,
  resetHref,
  resetLabel,
  action,
  locale = DEFAULT_LOCALE,
  className,
}: ListEmptyStateProps) {
  const t = getCommonMessages(locale).listContinuation;
  const resolvedMessage =
    message ?? (kind === "no-match" ? t.noMatchDefault : t.emptyDefault);
  const resolvedResetLabel = resetLabel ?? t.resetFilters;

  return (
    <div
      className={cn(
        "border-t border-rule py-rel-chapter text-center text-sm text-ink-2",
        className,
      )}
    >
      <p>{resolvedMessage}</p>
      {kind === "no-match" && (onReset || resetHref) && (
        <div className="mt-rel-cluster flex justify-center">
          {onReset ? (
            <Button type="button" variant="outline" size="md" className="min-h-11" onClick={onReset}>
              {resolvedResetLabel}
            </Button>
          ) : (
            <a
              href={resetHref}
              className="inline-flex min-h-11 items-center border border-ink px-inset-control-x font-mono text-xs tracking-[0.08em] uppercase text-ink transition-colors hover:bg-ink hover:text-paper"
            >
              {resolvedResetLabel}
            </a>
          )}
        </div>
      )}
      {action && <div className="mt-rel-cluster flex justify-center">{action}</div>}
    </div>
  );
}
