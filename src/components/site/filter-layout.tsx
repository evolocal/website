"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { cn } from "@/lib/utils";

export function FilterLayout({
  summary,
  panel,
  results,
  locale: explicitLocale,
}: {
  summary: ReactNode;
  panel: ReactNode;
  results: ReactNode;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale).common;
  const [open, setOpen] = useState(false);

  const handlePanelClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!open) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("a[href]")) {
      setOpen(false);
    }
  };

  return (
    <div className="relative mt-rel-section grid grid-cols-[minmax(0,1fr)] items-start gap-x-rel-split lg:grid-cols-[17rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <span aria-hidden className="absolute inset-y-0 start-[calc(17rem+1.25rem)] hidden w-px bg-rule-strong lg:block" />

      <div className="contents">
        <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-rel-cluster gap-y-rel-tight border-b border-rule-strong pb-rel-tight lg:col-start-2 lg:row-start-1">
          {summary}
          <button
            type="button"
            aria-expanded={open}
            aria-controls="filters"
            onClick={() => setOpen((value) => !value)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-rel-atomic border border-ink px-inset-control-compact-x py-inset-control-compact-y text-[13px] leading-5 text-ink transition-colors hover:bg-ink hover:text-paper lg:hidden"
          >
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform duration-150", open && "rotate-180")}
              strokeWidth={1.5}
              aria-hidden
            />
            {t.filtersButton}
          </button>
        </div>

        <div
          id="filters"
          onClick={handlePanelClick}
          className={cn(
            "my-5 lg:sticky lg:top-[var(--layout-sticky-top)] lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:m-0 lg:max-h-[calc(100dvh-var(--layout-sticky-top)-2rem)] lg:overflow-y-auto lg:pe-2",
            !open && "max-lg:hidden",
          )}
        >
          {panel}
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-start-2">{results}</div>
      </div>
    </div>
  );
}
