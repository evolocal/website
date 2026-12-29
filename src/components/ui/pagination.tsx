import { ChevronLeft, ChevronRight } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";
import { compactPagination, pageRange, pagination } from "@/modules/content/filters";

import "./pagination.css";

interface PaginationCountMeta {
  total?: number;
  pageSize?: number;
  locale?: Locale;
}

interface PaginationAppearanceMeta {
  label?: string;
  variant?: "page" | "module";
  className?: string;
}

interface PaginationAsyncMeta {
  ready?: boolean;
  busy?: boolean;
}

interface PaginationCursorMeta {
  cursorOnly?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
}

interface PaginationPageSizeControls {
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeHrefFor?: (pageSize: number) => string;
}

interface PaginationBaseProps
  extends PaginationCountMeta,
    PaginationAppearanceMeta,
    PaginationAsyncMeta,
    PaginationCursorMeta,
    PaginationPageSizeControls {
  page: number;
  totalPages: number;
}

interface PaginationLinkProps extends PaginationBaseProps {
  hrefFor: (page: number) => string;
  onPageChange?: never;
}

interface PaginationButtonProps extends PaginationBaseProps {
  onPageChange: (page: number) => void;
  hrefFor?: never;
}

export type PaginationProps = PaginationLinkProps | PaginationButtonProps;

function renderArrowControl(options: {
  direction: "prev" | "next";
  label: string;
  disabled: boolean;
  targetPage: number;
  touch: boolean;
  hrefFor?: (page: number) => string;
  onPageChange?: (page: number) => void;
}) {
  const Icon = options.direction === "prev" ? ChevronLeft : ChevronRight;
  const baseClass = cn(
    "pg-arrow rounded-none border border-rule-strong font-mono text-ink transition-colors",
    options.touch && "pg-arrow--touch",
    options.disabled
      ? "cursor-not-allowed opacity-40"
      : "cursor-pointer hover:border-ink hover:text-ink",
  );

  if (options.onPageChange) {
    return (
      <button
        type="button"
        aria-label={options.label}
        disabled={options.disabled}
        onClick={() => options.onPageChange?.(options.targetPage)}
        className={baseClass}
      >
        <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden />
      </button>
    );
  }

  if (options.disabled || !options.hrefFor) {
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={options.label}
        className={baseClass}
      >
        <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden />
      </span>
    );
  }

  return (
    <a
      href={options.hrefFor(options.targetPage)}
      rel={options.direction}
      aria-label={options.label}
      data-page-nav="true"
      className={baseClass}
    >
      <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden />
    </a>
  );
}

function renderNumberEntry(options: {
  entry: number | "gap";
  index: number;
  currentPage: number;
  touch: boolean;
  disabled: boolean;
  pageNumberAria: (p: number) => string;
  hrefFor?: (page: number) => string;
  onPageChange?: (page: number) => void;
}) {
  if (options.entry === "gap") {
    return (
      <span
        key={`gap-${options.index}`}
        className={cn("pg-gap font-mono text-xs text-ink-3", options.touch && "pg-gap--touch")}
        aria-hidden
      >
        …
      </span>
    );
  }

  const isCurrent = options.entry === options.currentPage;
  const activeClass = cn(
    "pg-cell bg-ink px-1 font-mono text-xs tabular-nums text-paper",
    options.touch && "pg-cell--touch text-[13px]",
  );
  const idleClass = cn(
    "pg-cell px-1 font-mono text-xs tabular-nums text-ink-2 transition-colors hover:bg-surface-hover hover:text-ink",
    options.touch && "pg-cell--touch text-[13px]",
    options.disabled && "pointer-events-none opacity-50",
  );

  if (isCurrent) {
    return (
      <span key={options.entry} aria-current="page" className={activeClass}>
        {options.entry}
      </span>
    );
  }

  const pageNum = options.entry;
  if (options.onPageChange) {
    return (
      <button
        key={pageNum}
        type="button"
        disabled={options.disabled}
        aria-label={options.pageNumberAria(pageNum)}
        onClick={() => options.onPageChange?.(pageNum)}
        className={cn(idleClass, "cursor-pointer")}
      >
        {pageNum}
      </button>
    );
  }

  return (
    <a
      key={pageNum}
      href={options.hrefFor?.(pageNum)}
      aria-label={options.pageNumberAria(pageNum)}
      data-page-nav="true"
      className={idleClass}
    >
      {pageNum}
    </a>
  );
}

export function Pagination(props: PaginationProps) {
  const {
    page,
    totalPages,
    total,
    pageSize,
    locale = DEFAULT_LOCALE,
    label,
    variant = "page",
    ready = true,
    busy = false,
    cursorOnly = false,
    hasPrev,
    hasNext,
    className,
    pageSizeOptions,
    onPageSizeChange,
    pageSizeHrefFor,
    hrefFor,
    onPageChange,
  } = props;

  const t = getCommonMessages(locale).pagination;
  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, Math.trunc(page)), safeTotalPages);
  const canGoPrev = hasPrev ?? safePage > 1;
  const canGoNext = hasNext ?? safePage < safeTotalPages;
  const hasRange = typeof total === "number" && typeof pageSize === "number";
  const range = hasRange ? pageRange(safePage, pageSize, total) : null;
  const desktopEntries = cursorOnly ? [] : pagination(safePage, safeTotalPages);
  const mobileEntries = cursorOnly ? [] : compactPagination(safePage, safeTotalPages);

  const showControls = cursorOnly
    ? canGoPrev || canGoNext
    : safeTotalPages > 1;
  const showBar = !ready || showControls || (hasRange && (total ?? 0) > 0 && variant === "module");

  if (!showBar && !hasRange) return null;
  if (!showBar && hasRange && (total ?? 0) === 0) return null;
  if (!showControls && variant === "page" && ready && (!pageSizeOptions || pageSizeOptions.length <= 1)) {
    if (!hasRange || (total ?? 0) === 0) return null;
  }

  const navClass =
    variant === "module"
      ? cn(
          "pg-bar shrink-0 border-t border-rule-strong bg-paper px-inset-nested-sm py-3",
          className,
        )
      : cn(
          "pg-bar mt-rel-cluster pt-rel-tight",
          className,
        );

  const summaryText = range && range.total > 0
    ? t.rangeOf(range.start, range.end, range.total)
    : !cursorOnly && safeTotalPages > 1
      ? t.pageOf(safePage, safeTotalPages)
      : null;

  return (
    <nav aria-label={label ?? t.navAria} className={navClass} aria-busy={busy || !ready || undefined}>
      <div
        data-ready={ready ? "true" : "false"}
        className={cn(
          "pg-content flex flex-wrap items-center justify-between gap-rel-group",
          variant === "module" && "gap-rel-tight",
        )}
      >
        <div
          className={cn(
            "flex flex-wrap items-center gap-rel-group",
            variant === "page" && "max-sm:w-full max-sm:justify-between",
          )}
        >
          {summaryText && (
            <span className="font-mono text-xs tabular-nums text-ink-2">
              {summaryText}
            </span>
          )}
          {pageSizeOptions && pageSizeOptions.length > 1 && pageSize && (onPageSizeChange || pageSizeHrefFor) && (
            <span className="inline-flex items-center gap-rel-atomic font-mono text-xs text-ink-3">
              <span className="sr-only">{t.pageSizeLabel}</span>
              {pageSizeOptions.map((opt) => {
                const active = opt === pageSize;
                const optClass = cn(
                  "inline-flex min-h-7 min-w-7 max-sm:min-h-11 max-sm:min-w-11 items-center justify-center px-2 font-mono text-xs tabular-nums transition-colors",
                  active
                    ? "bg-ink text-paper"
                    : "border border-rule text-ink-2 hover:border-ink hover:text-ink",
                );
                if (active) {
                  return (
                    <span key={opt} aria-current="true" className={optClass}>
                      {opt}
                    </span>
                  );
                }
                if (onPageSizeChange) {
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={busy}
                      onClick={() => onPageSizeChange(opt)}
                      className={cn(optClass, "cursor-pointer")}
                    >
                      {opt}
                    </button>
                  );
                }
                return (
                  <a key={opt} href={pageSizeHrefFor?.(opt)} data-page-nav="true" className={optClass}>
                    {opt}
                  </a>
                );
              })}
            </span>
          )}
        </div>

        {showControls && (
          <>
            <div className="hidden items-center gap-1 sm:flex">
              {renderArrowControl({
                direction: "prev",
                label: t.prev,
                disabled: busy || !canGoPrev,
                targetPage: Math.max(1, safePage - 1),
                touch: false,
                hrefFor,
                onPageChange,
              })}
              {desktopEntries.length > 0 && (
                <div className="mx-1 flex items-center gap-1">
                  {desktopEntries.map((entry, index) =>
                    renderNumberEntry({
                      entry,
                      index,
                      currentPage: safePage,
                      touch: false,
                      disabled: busy,
                      pageNumberAria: t.pageNumberAria,
                      hrefFor,
                      onPageChange,
                    }),
                  )}
                </div>
              )}
              {renderArrowControl({
                direction: "next",
                label: t.next,
                disabled: busy || !canGoNext,
                targetPage: cursorOnly ? safePage + 1 : Math.min(safeTotalPages, safePage + 1),
                touch: false,
                hrefFor,
                onPageChange,
              })}
            </div>

            <div className="flex w-full items-center justify-between gap-1 sm:hidden">
              {renderArrowControl({
                direction: "prev",
                label: t.prev,
                disabled: busy || !canGoPrev,
                targetPage: Math.max(1, safePage - 1),
                touch: true,
                hrefFor,
                onPageChange,
              })}
              {mobileEntries.length > 0 && (
                <div className="flex items-center gap-1">
                  {mobileEntries.map((entry, index) =>
                    renderNumberEntry({
                      entry,
                      index,
                      currentPage: safePage,
                      touch: true,
                      disabled: busy,
                      pageNumberAria: t.pageNumberAria,
                      hrefFor,
                      onPageChange,
                    }),
                  )}
                </div>
              )}
              {renderArrowControl({
                direction: "next",
                label: t.next,
                disabled: busy || !canGoNext,
                targetPage: cursorOnly ? safePage + 1 : Math.min(safeTotalPages, safePage + 1),
                touch: true,
                hrefFor,
                onPageChange,
              })}
            </div>
          </>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {busy ? t.loadingStatus : summaryText ?? ""}
      </span>
    </nav>
  );
}
