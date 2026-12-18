"use client";

import { useRef, type KeyboardEvent } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import type { BenchmarkTab } from "@/modules/community/benchmark-rows";

export interface BenchmarkTabItem {
  id: BenchmarkTab;
  label: string;
  count?: number | null;
}

export function benchmarkTabId(tab: BenchmarkTab): string {
  return `benchmarks-tab-${tab}`;
}

export function benchmarkPanelId(tab: BenchmarkTab): string {
  return `benchmarks-panel-${tab}`;
}

export function BenchmarksTabs({
  items,
  active,
  onChange,
  locale: explicitLocale,
}: {
  items: BenchmarkTabItem[];
  active: BenchmarkTab;
  onChange: (tab: BenchmarkTab) => void;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale).tabs;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const idx = items.findIndex((item) => item.id === active);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = items[(idx + step + items.length) % items.length];
    onChange(next.id);
    refs.current[next.id]?.focus();
  };

  return (
    <ScrollArea axis="x">
      <div
        role="tablist"
        aria-label={t.tablistAria}
        onKeyDown={onKeyDown}
        className="relative flex min-w-full w-max gap-rel-block before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:h-px before:bg-rule-strong"
      >
        {items.map((item) => {
          const selected = item.id === active;
          return (
            <button
              key={item.id}
              ref={(el) => {
                refs.current[item.id] = el;
              }}
              id={benchmarkTabId(item.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={benchmarkPanelId(item.id)}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(item.id)}
              className={`relative z-[1] inline-flex shrink-0 cursor-pointer items-baseline gap-rel-atomic border-b-2 py-inset-row-y text-sm transition-colors duration-150 ${
                selected ? "border-seal text-ink" : "border-transparent text-ink-3 hover:text-ink"
              }`}
            >
              {item.label}
              {item.count !== undefined && (
                <span className="font-mono text-[11px] tabular-nums text-ink-3">
                  {item.count === null ? "…" : item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </ScrollArea>
  );
}
