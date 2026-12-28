"use client";

import Link from "next/link";
import type { Route } from "next";
import type { UrlObject } from "node:url";
import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";

type TabDotNeutralTone = "ink" | "muted";
type TabDotSignalTone = "seal" | "amber" | "red";
export type TabDotTone = TabDotNeutralTone | TabDotSignalTone;

const DOT_TONE_CLASS: Record<TabDotTone, string> = {
  ink: "bg-ink",
  muted: "bg-ink-3/60",
  seal: "bg-seal",
  amber: "bg-amber",
  red: "bg-red",
};

interface TabBarItemBaseIdentity<T extends string = string> {
  id: T;
  label: ReactNode;
}

interface TabBarItemBaseState {
  count?: number | null;
  dotTone?: TabDotTone;
  dotClassName?: string;
}

interface TabBarItemBase<T extends string = string>
  extends TabBarItemBaseIdentity<T>,
    TabBarItemBaseState {
  disabled?: boolean;
}

export interface TabBarButtonItem<T extends string = string> extends TabBarItemBase<T> {
  controlsId?: string;
  tabElementId?: string;
  href?: never;
}

export interface TabBarLinkItem<T extends string = string> extends TabBarItemBase<T> {
  href: Route | UrlObject | string;
}

interface TabBarSharedProps<T extends string> {
  active: T;
  ariaLabel: string;
  activeAccent?: "ink" | "seal";
  className?: string;
  listClassName?: string;
}

export interface TabBarButtonProps<T extends string = string> extends TabBarSharedProps<T> {
  items: readonly TabBarButtonItem<T>[];
  onChange: (id: T) => void;
}

export interface TabBarLinkProps<T extends string = string> extends TabBarSharedProps<T> {
  items: readonly TabBarLinkItem<T>[];
  onChange?: never;
}

export type TabBarProps<T extends string = string> = TabBarButtonProps<T> | TabBarLinkProps<T>;

function renderTabInner(item: TabBarItemBase) {
  const dotClass = item.dotClassName ?? (item.dotTone ? DOT_TONE_CLASS[item.dotTone] : null);
  return (
    <>
      {dotClass && (
        <span
          aria-hidden="true"
          className={cn("h-[7px] w-[7px] shrink-0 rounded-full", dotClass)}
        />
      )}
      <span>{item.label}</span>
      {item.count !== undefined && (
        <span className="font-mono text-[11px] leading-4 text-ink-3 tabular-nums">
          {item.count === null ? "…" : item.count}
        </span>
      )}
    </>
  );
}

function tabItemClass(selected: boolean, activeAccent: "ink" | "seal", disabled?: boolean): string {
  return cn(
    "relative z-[1] -mb-px inline-flex shrink-0 cursor-pointer items-center gap-rel-tight border-b-2 py-inset-row-y text-sm leading-5 no-underline transition-colors duration-150",
    selected
      ? activeAccent === "seal"
        ? "border-seal text-ink"
        : "border-ink text-ink"
      : "border-transparent text-ink-3 hover:text-ink",
    disabled && "pointer-events-none opacity-50",
  );
}

export function TabBar<T extends string = string>(props: TabBarProps<T>) {
  const { active, ariaLabel, activeAccent = "ink", className, listClassName } = props;
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  if (typeof props.onChange === "function") {
    const { items, onChange } = props;

    const moveToNextEnabled = (startIndex: number, step: 1 | -1) => {
      const len = items.length;
      for (let offset = 0; offset < len; offset += 1) {
        const idx = (startIndex + offset * step + len) % len;
        const candidate = items[idx];
        if (candidate && !candidate.disabled) {
          onChange(candidate.id);
          buttonRefs.current[candidate.id]?.focus();
          return;
        }
      }
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (items.length === 0) return;
      const currentIdx = items.findIndex((item) => item.id === active);

      if (event.key === "ArrowRight") {
        event.preventDefault();
        moveToNextEnabled(currentIdx + 1, 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        moveToNextEnabled(currentIdx - 1, -1);
      } else if (event.key === "Home") {
        event.preventDefault();
        moveToNextEnabled(0, 1);
      } else if (event.key === "End") {
        event.preventDefault();
        moveToNextEnabled(items.length - 1, -1);
      }
    };

    return (
      <ScrollArea axis="x" className={className}>
        <div
          role="tablist"
          aria-label={ariaLabel}
          onKeyDown={handleKeyDown}
          className={cn("flex min-w-full w-max items-end gap-rel-block border-b border-rule", listClassName)}
        >
          {items.map((item) => {
            const selected = item.id === active;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  buttonRefs.current[item.id] = el;
                }}
                id={item.tabElementId}
                type="button"
                role="tab"
                disabled={item.disabled}
                aria-selected={selected}
                aria-controls={item.controlsId}
                tabIndex={selected ? 0 : -1}
                onClick={() => onChange(item.id)}
                className={tabItemClass(selected, activeAccent, item.disabled)}
              >
                {renderTabInner(item)}
              </button>
            );
          })}
        </div>
      </ScrollArea>
    );
  }

  return (
    <ScrollArea axis="x" className={className}>
      <nav
        aria-label={ariaLabel}
        className={cn("flex min-w-full w-max items-end gap-rel-block border-b border-rule", listClassName)}
      >
        {props.items.map((item) => {
          const selected = item.id === active;
          const resolvedHref = typeof item.href === "string" ? asRoute(item.href) : item.href;
          return (
            <Link
              key={item.id}
              href={resolvedHref}
              aria-current={selected ? "page" : undefined}
              aria-disabled={item.disabled || undefined}
              tabIndex={item.disabled ? -1 : undefined}
              className={tabItemClass(selected, activeAccent, item.disabled)}
            >
              {renderTabInner(item)}
            </Link>
          );
        })}
      </nav>
    </ScrollArea>
  );
}
