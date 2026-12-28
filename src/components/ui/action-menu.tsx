"use client";

import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { IconButton } from "@/components/ui/icon-button";
import { useLocale } from "@/lib/i18n/context";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";

interface ActionMenuItemIdentity {
  id?: string;
  label: string;
  icon?: ReactNode;
}

interface ActionMenuItemState {
  tone?: "default" | "danger";
  disabled?: boolean;
  dividerBefore?: boolean;
}

type ActionMenuItemBase = ActionMenuItemIdentity & ActionMenuItemState;

export interface ActionMenuButtonItem extends ActionMenuItemBase {
  onClick: () => void | Promise<void>;
  confirmLabel?: string;
  href?: never;
  external?: never;
}

export interface ActionMenuLinkItem extends ActionMenuItemBase {
  href: string;
  external?: boolean;
  onClick?: never;
  confirmLabel?: never;
}

export type ActionMenuItem = ActionMenuButtonItem | ActionMenuLinkItem;

interface ActionMenuTriggerLabelProps {
  label?: string;
  triggerIcon?: ReactNode;
}

interface ActionMenuTriggerStyleProps {
  triggerVariant?: "ghost" | "outline";
  triggerSize?: "sm" | "md";
  align?: "start" | "end";
}

interface ActionMenuSurfaceProps {
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
}

export interface ActionMenuProps
  extends ActionMenuTriggerLabelProps,
    ActionMenuTriggerStyleProps,
    ActionMenuSurfaceProps {
  items: readonly ActionMenuItem[];
}

function isExternalHref(href: string, explicit?: boolean): boolean {
  return explicit === true || /^https?:\/\//i.test(href);
}

export function ActionMenu({
  items,
  label,
  triggerIcon,
  triggerVariant = "ghost",
  triggerSize = "sm",
  align = "end",
  disabled = false,
  className,
  menuClassName,
}: ActionMenuProps) {
  const locale = useLocale();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | HTMLAnchorElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [armedIndex, setArmedIndex] = useState<number | null>(null);

  const resolvedLabel = label ?? (locale === "zh" ? "更多操作" : "More actions");

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setArmedIndex(null);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && (!(event.target instanceof Node) || !rootRef.current.contains(event.target))) {
        setOpen(false);
        setArmedIndex(null);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        setArmedIndex(null);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  const focusEnabledItem = (startIndex: number, step: 1 | -1) => {
    const count = items.length;
    for (let offset = 0; offset < count; offset += 1) {
      const idx = (startIndex + offset * step + count) % count;
      if (!items[idx]?.disabled) {
        itemRefs.current[idx]?.focus();
        return;
      }
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const activeIdx = itemRefs.current.findIndex((el) => el === document.activeElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const start = activeIdx === -1 ? (step === 1 ? 0 : items.length - 1) : activeIdx + step;
      focusEnabledItem(start, step);
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      focusEnabledItem(0, 1);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      focusEnabledItem(items.length - 1, -1);
    }
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const startIdx = event.key === "ArrowUp" ? items.length - 1 : 0;
      const step: 1 | -1 = event.key === "ArrowUp" ? -1 : 1;
      if (!open) {
        setOpen(true);
      }
      requestAnimationFrame(() => focusEnabledItem(startIdx, step));
    } else if ((event.key === "Enter" || event.key === " ") && !open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
      requestAnimationFrame(() => focusEnabledItem(0, 1));
    }
  };

  return (
    <div
      ref={rootRef}
      className={cn("relative inline-flex", className)}
      onBlur={(event) => {
        if (open && (!(event.relatedTarget instanceof Node) || !rootRef.current?.contains(event.relatedTarget))) {
          closeMenu();
        }
      }}
    >
      <IconButton
        ref={triggerRef}
        label={resolvedLabel}
        variant={triggerVariant}
        size={triggerSize}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) {
            closeMenu();
          } else {
            setOpen(true);
          }
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {triggerIcon ?? <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />}
      </IconButton>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={resolvedLabel}
          onKeyDown={handleMenuKeyDown}
          className={cn(
            "absolute top-full z-30 mt-rel-atomic min-w-44 rounded-none border border-rule-strong bg-paper py-inset-micro-y",
            align === "end" ? "end-0" : "start-0",
            menuClassName,
          )}
        >
          {items.map((item, idx) => {
            const key = item.id ?? `${item.label}-${idx}`;
            const isDanger = item.tone === "danger";
            const isArmed = armedIndex === idx;
            const itemClass = cn(
              "flex w-full cursor-pointer items-center gap-rel-tight px-inset-control-compact-x py-inset-control-y text-start text-[13px] leading-5 no-underline transition-colors duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
              isArmed
                ? "bg-red text-paper hover:bg-red focus-visible:bg-red"
                : isDanger
                  ? "text-red hover:bg-red-tint focus-visible:bg-red-tint"
                  : "text-ink hover:bg-surface-hover focus-visible:bg-surface-hover",
              item.disabled && "pointer-events-none opacity-50",
            );

            return (
              <Fragment key={key}>
                {item.dividerBefore && idx > 0 && (
                  <div role="separator" className="my-rel-atomic border-t border-rule" />
                )}
                {"href" in item && item.href !== undefined ? (
                  isExternalHref(item.href, item.external) ? (
                    <a
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      role="menuitem"
                      aria-disabled={item.disabled || undefined}
                      tabIndex={item.disabled ? -1 : 0}
                      className={itemClass}
                      onClick={() => closeMenu()}
                    >
                      {item.icon && <span className="shrink-0" aria-hidden="true">{item.icon}</span>}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </a>
                  ) : (
                    <Link
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      href={asRoute(item.href)}
                      role="menuitem"
                      aria-disabled={item.disabled || undefined}
                      tabIndex={item.disabled ? -1 : 0}
                      className={itemClass}
                      onClick={() => closeMenu()}
                    >
                      {item.icon && <span className="shrink-0" aria-hidden="true">{item.icon}</span>}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </Link>
                  )
                ) : (
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    className={itemClass}
                    onClick={() => {
                      if (item.confirmLabel && !isArmed) {
                        setArmedIndex(idx);
                        return;
                      }
                      closeMenu(true);
                      void item.onClick();
                    }}
                  >
                    {item.icon && <span className="shrink-0" aria-hidden="true">{item.icon}</span>}
                    <span className="min-w-0 flex-1 truncate">
                      {isArmed && item.confirmLabel ? item.confirmLabel : item.label}
                    </span>
                  </button>
                )}
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
