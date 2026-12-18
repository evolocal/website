"use client";

import { ChevronDown } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export interface DropdownSelectOption {
  value: string;
  label: string;
  /** Compact metadata shown next to the trigger label when this option is selected. */
  triggerMeta?: string;
  /** Right-aligned tabular metadata shown inside the option row. */
  count?: number | string;
  /** Full descriptive tooltip when the trigger or option text truncates. */
  title?: string;
  /** Draw a stronger hairline below this option (e.g., separating "All" from concrete items). */
  dividerAfter?: boolean;
}

export interface DropdownSelectProps {
  id?: string;
  value: string;
  options: readonly DropdownSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  ariaLabelledBy?: string;
  listboxLabel?: string;
  /** Highlights the trigger with the site's seal accent and 7px active filter dot. */
  active?: boolean;
  /** Preferred horizontal menu alignment relative to the trigger. */
  align?: "start" | "end";
  /** Initial open state (intended for static verification/tests). */
  defaultOpen?: boolean;
  triggerClassName?: string;
  menuClassName?: string;
}

const VIEWPORT_MARGIN_PX = 16;
const STICKY_HEADER_CLEARANCE_PX = 88;
const DEFAULT_MENU_MAX_HEIGHT_PX = 272;
const MIN_MENU_HEIGHT_PX = 72;
const MENU_OFFSET_AND_BORDER_PX = 6;
const TYPEAHEAD_RESET_MS = 500;
const SCROLLABLE_THRESHOLD = 7;

export function computeDropdownMenuMaxHeight(availableSpace: number): number {
  return Math.min(
    DEFAULT_MENU_MAX_HEIGHT_PX,
    Math.max(MIN_MENU_HEIGHT_PX, Math.floor(availableSpace - MENU_OFFSET_AND_BORDER_PX)),
  );
}

export function findNextDropdownIndex(
  currentIndex: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
  count: number,
): number {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const base = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  if (key === "ArrowDown") return (base + 1) % count;
  return (base - 1 + count) % count;
}

export function findTypeaheadOptionIndex(
  options: readonly Pick<DropdownSelectOption, "label">[],
  query: string,
  startIndex: number,
): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized || options.length === 0) return -1;
  const start = startIndex >= 0 && startIndex < options.length ? startIndex : 0;

  for (let offset = 0; offset < options.length; offset += 1) {
    const idx = (start + offset) % options.length;
    if (options[idx]!.label.toLowerCase().startsWith(normalized)) {
      return idx;
    }
  }
  for (let offset = 0; offset < options.length; offset += 1) {
    const idx = (start + offset) % options.length;
    if (options[idx]!.label.toLowerCase().includes(normalized)) {
      return idx;
    }
  }
  return -1;
}

export function DropdownSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  listboxLabel,
  active = false,
  align = "start",
  defaultOpen = false,
  triggerClassName,
  menuClassName,
}: DropdownSelectProps) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selectedOption = options[selectedIndex] ?? options[0];

  const [open, setOpen] = useState(defaultOpen);
  const [highlightedIndex, setHighlightedIndex] = useState(selectedIndex);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: "",
    timer: null,
  });

  const safeHighlightedIndex =
    options.length > 0 ? Math.min(Math.max(highlightedIndex, 0), options.length - 1) : -1;

  const clearTypeahead = useCallback(() => {
    if (typeaheadRef.current.timer !== null) {
      window.clearTimeout(typeaheadRef.current.timer);
      typeaheadRef.current.timer = null;
    }
    typeaheadRef.current.buffer = "";
  }, []);

  const closeMenu = useCallback(
    (restoreFocus: boolean) => {
      clearTypeahead();
      setOpen(false);
      if (restoreFocus) {
        triggerRef.current?.focus({ preventScroll: true });
      }
    },
    [clearTypeahead],
  );

  const openMenu = useCallback(
    (initialIndex?: number) => {
      if (options.length === 0) return;
      const target = initialIndex ?? selectedIndex;
      setHighlightedIndex(Math.min(Math.max(target, 0), options.length - 1));
      setOpen(true);
    },
    [options.length, selectedIndex],
  );

  const selectIndex = useCallback(
    (index: number) => {
      const next = options[index];
      if (!next) return;
      if (next.value !== value) {
        onChange(next.value);
      }
      closeMenu(true);
    },
    [closeMenu, onChange, options, value],
  );

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      closeMenu(false);
    };
    const handleWindowResize = () => {
      closeMenu(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleWindowResize);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleWindowResize);
    };
  }, [closeMenu, open]);

  useEffect(() => {
    return () => clearTypeahead();
  }, [clearTypeahead]);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;

    panel.dataset.side = "bottom";
    panel.style.transform = "";
    if (viewportRef.current) {
      viewportRef.current.style.maxHeight = "";
    }

    const triggerRect = trigger.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const spaceBelow = window.innerHeight - triggerRect.bottom - VIEWPORT_MARGIN_PX;
    const spaceAbove = triggerRect.top - STICKY_HEADER_CLEARANCE_PX;
    const flipUp = spaceBelow < panelRect.height && spaceAbove > spaceBelow;

    if (flipUp) {
      panel.dataset.side = "top";
    }
    if (viewportRef.current) {
      const availableSpace = flipUp ? spaceAbove : spaceBelow;
      viewportRef.current.style.maxHeight = `${computeDropdownMenuMaxHeight(availableSpace)}px`;
    }

    const updatedRect = panel.getBoundingClientRect();
    let shiftX = 0;
    if (updatedRect.right > window.innerWidth - VIEWPORT_MARGIN_PX) {
      shiftX = window.innerWidth - VIEWPORT_MARGIN_PX - updatedRect.right;
    }
    if (updatedRect.left + shiftX < VIEWPORT_MARGIN_PX) {
      shiftX = VIEWPORT_MARGIN_PX - updatedRect.left;
    }
    if (shiftX !== 0) {
      panel.style.transform = `translateX(${Math.round(shiftX)}px)`;
    }

    listboxRef.current?.focus({ preventScroll: true });
    const activeNode = optionRefs.current[safeHighlightedIndex];
    if (activeNode && typeof activeNode.scrollIntoView === "function") {
      activeNode.scrollIntoView({ block: "nearest" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only measure & focus when opening.
  }, [open]);

  const scrollOptionIntoView = useCallback((index: number) => {
    const node = optionRefs.current[index];
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, []);

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openMenu(selectedIndex);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openMenu(selectedIndex);
    } else if (event.key === "Home") {
      event.preventDefault();
      openMenu(0);
    } else if (event.key === "End") {
      event.preventDefault();
      openMenu(options.length - 1);
    }
  };

  const handleListboxKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === "Tab") {
      closeMenu(false);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (safeHighlightedIndex >= 0) {
        selectIndex(safeHighlightedIndex);
      }
      return;
    }
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      const next = findNextDropdownIndex(safeHighlightedIndex, event.key, options.length);
      if (next >= 0) {
        setHighlightedIndex(next);
        scrollOptionIntoView(next);
      }
      return;
    }

    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const ta = typeaheadRef.current;
      if (ta.timer !== null) window.clearTimeout(ta.timer);
      const nextBuffer = ta.buffer + event.key;
      ta.buffer = nextBuffer;
      ta.timer = window.setTimeout(() => {
        ta.buffer = "";
        ta.timer = null;
      }, TYPEAHEAD_RESET_MS);

      const searchFrom = nextBuffer.length === 1 ? (safeHighlightedIndex + 1) % options.length : safeHighlightedIndex;
      const match = findTypeaheadOptionIndex(options, nextBuffer, searchFrom);
      if (match >= 0) {
        setHighlightedIndex(match);
        scrollOptionIntoView(match);
      }
    }
  };

  const handleOptionPointerMove = (index: number, event: PointerEvent<HTMLButtonElement>) => {
    const prev = pointerPosRef.current;
    if (prev && prev.x === event.clientX && prev.y === event.clientY) {
      return;
    }
    pointerPosRef.current = { x: event.clientX, y: event.clientY };
    if (index !== safeHighlightedIndex) {
      setHighlightedIndex(index);
    }
  };

  if (!selectedOption) return null;

  const isScrollable = options.length > SCROLLABLE_THRESHOLD;
  const triggerTitle =
    selectedOption.title ??
    (selectedOption.triggerMeta ? `${selectedOption.label} · ${selectedOption.triggerMeta}` : selectedOption.label);

  return (
    <div
      ref={rootRef}
      className="relative inline-block max-w-full"
      onBlur={(event) => {
        if (!open) return;
        const related = event.relatedTarget as Node | null;
        if (related && rootRef.current?.contains(related)) return;
        closeMenu(false);
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-active={active ? "true" : undefined}
        data-open={open ? "true" : undefined}
        title={triggerTitle}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          "group inline-flex h-9 max-w-[240px] cursor-pointer items-center gap-rel-tight border px-inset-control-compact-x font-mono text-xs leading-none transition-colors duration-150 focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-seal",
          active
            ? open
              ? "border-ink bg-seal-tint text-ink"
              : "border-seal bg-seal-tint/70 text-ink hover:border-ink hover:bg-seal-tint"
            : open
              ? "border-ink bg-paper text-ink"
              : "border-rule-strong bg-transparent text-ink hover:border-ink hover:bg-ink/[0.03]",
          triggerClassName,
        )}
      >
        {active && (
          <span
            aria-hidden="true"
            className="h-[7px] w-[7px] shrink-0 rounded-full bg-seal"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{selectedOption.label}</span>
        {selectedOption.triggerMeta && (
          <span
            className={cn(
              "shrink-0 text-[11px] tabular-nums",
              active ? "text-ink-2" : "text-ink-3",
            )}
          >
            {selectedOption.triggerMeta}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          strokeWidth={1.5}
          className={cn(
            "h-4 w-4 shrink-0 transition-transform duration-150",
            open
              ? "rotate-180 text-ink"
              : active
                ? "text-ink-2 group-hover:text-ink"
                : "text-ink-3 group-hover:text-ink",
          )}
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          data-side="bottom"
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            "absolute top-full z-30 mt-1 min-w-full max-w-[min(320px,calc(100vw-32px))] border border-ink bg-paper data-[side=top]:top-auto data-[side=top]:bottom-full data-[side=top]:mt-0 data-[side=top]:mb-1",
            align === "end" ? "right-0" : "left-0",
            menuClassName,
          )}
        >
          <ScrollArea
            axis="y"
            variant="menu"
            overscrollContain
            padEdge={false}
            viewportRef={viewportRef}
            viewportClassName="max-h-[272px]"
          >
            <div
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              tabIndex={-1}
              aria-label={listboxLabel ?? ariaLabel}
              aria-activedescendant={safeHighlightedIndex >= 0 ? optionId(safeHighlightedIndex) : undefined}
              onKeyDown={handleListboxKeyDown}
              className="outline-none"
            >
              {options.map((option, index) => {
                const isSelected = option.value === value;
                const isHighlighted = index === safeHighlightedIndex;
                return (
                  <button
                    key={option.value}
                    ref={(node) => {
                      optionRefs.current[index] = node;
                    }}
                    id={optionId(index)}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={isSelected}
                    data-highlighted={isHighlighted ? "true" : undefined}
                    title={option.title ?? option.label}
                    onClick={() => selectIndex(index)}
                    onPointerMove={(event) => handleOptionPointerMove(index, event)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-rel-tight py-inset-control-y pl-inset-control-compact-x text-left font-mono text-xs leading-5 transition-colors duration-100",
                      isScrollable ? "pr-4" : "pr-inset-control-compact-x",
                      option.dividerAfter
                        ? "border-b border-rule-strong"
                        : "border-b border-rule last:border-b-0",
                      isSelected
                        ? isHighlighted
                          ? "bg-seal-tint text-ink"
                          : "bg-seal-tint/70 text-ink"
                        : isHighlighted
                          ? "bg-ink/[0.045] text-ink"
                          : "bg-transparent text-ink-2",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-[7px] w-[7px] shrink-0 rounded-full",
                        isSelected ? "bg-seal" : "bg-transparent",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {option.count !== undefined && (
                      <span
                        className={cn(
                          "shrink-0 pl-rel-tight text-[11px] tabular-nums",
                          isSelected ? "text-seal" : "text-ink-3",
                        )}
                      >
                        {option.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}
