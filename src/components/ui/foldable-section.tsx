"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type TransitionEvent,
} from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { prefersReducedMotion, restoreScrollInstant } from "@/lib/list-return-state";
import { cn } from "@/lib/utils";

import "./foldable-section.css";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]",
].join(", ");

const PREV_TABINDEX_ATTR = "data-fold-prev-tabindex";
const MOBILE_MEDIA_QUERY = "(max-width: 47.99rem)";

interface FoldableSectionLabels {
  openLabel: string;
  closeLabel?: string;
  locale?: Locale;
}

interface FoldableSectionGeometry {
  collapsedHeight?: number;
  fadeHeight?: number;
  minHiddenHeight?: number;
}

interface FoldableSectionPresentation {
  mobileOnly?: boolean;
  className?: string;
  buttonClassName?: string;
}

export interface FoldableSectionProps
  extends FoldableSectionLabels,
    FoldableSectionGeometry,
    FoldableSectionPresentation {
  children: ReactNode;
}

function syncHiddenFocusables(container: HTMLElement, folded: boolean, visibleCutoff: number): void {
  const nodes = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  const containerTop = container.getBoundingClientRect().top;
  for (const el of nodes) {
    if (!folded) {
      if (el.hasAttribute(PREV_TABINDEX_ATTR)) {
        const prev = el.getAttribute(PREV_TABINDEX_ATTR);
        if (prev === "") el.removeAttribute("tabindex");
        else if (prev !== null) el.setAttribute("tabindex", prev);
        el.removeAttribute(PREV_TABINDEX_ATTR);
      }
      continue;
    }
    const rect = el.getBoundingClientRect();
    const relTop = rect.top - containerTop;
    const isHiddenBelowFold = relTop >= visibleCutoff;
    if (isHiddenBelowFold) {
      if (!el.hasAttribute(PREV_TABINDEX_ATTR)) {
        el.setAttribute(PREV_TABINDEX_ATTR, el.getAttribute("tabindex") ?? "");
      }
      el.setAttribute("tabindex", "-1");
    } else if (el.hasAttribute(PREV_TABINDEX_ATTR)) {
      const prev = el.getAttribute(PREV_TABINDEX_ATTR);
      if (prev === "") el.removeAttribute("tabindex");
      else if (prev !== null) el.setAttribute("tabindex", prev);
      el.removeAttribute(PREV_TABINDEX_ATTR);
    }
  }
}

function subscribeMobileMedia(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getMobileMediaSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

function getMobileMediaServerSnapshot(): boolean {
  return false;
}

export function FoldableSection({
  children,
  openLabel,
  closeLabel,
  collapsedHeight = 304,
  fadeHeight = 72,
  minHiddenHeight = 84,
  mobileOnly = false,
  locale = DEFAULT_LOCALE,
  className,
  buttonClassName,
}: FoldableSectionProps) {
  const contentId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pendingCollapseReturnRef = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const isMobileViewport = useSyncExternalStore(
    subscribeMobileMedia,
    getMobileMediaSnapshot,
    getMobileMediaServerSnapshot,
  );
  const matchesViewport = mobileOnly ? isMobileViewport : true;
  const [measuredHeight, setMeasuredHeight] = useState<number>(0);

  const t = getCommonMessages(locale).listContinuation;
  const resolvedCloseLabel = closeLabel ?? t.showLess;

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      setMeasuredHeight(el.scrollHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, matchesViewport]);

  const canFold = matchesViewport && measuredHeight > collapsedHeight + minHiddenHeight;
  const isFolded = canFold && !expanded;

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    syncHiddenFocusables(el, isFolded, Math.max(0, collapsedHeight - Math.floor(fadeHeight / 2)));
    return () => {
      if (isFolded) syncHiddenFocusables(el, false, 0);
    };
  }, [isFolded, collapsedHeight, fadeHeight, measuredHeight]);

  const scrollToFoldOrigin = (instant: boolean) => {
    if (!rootRef.current) return;
    const navOffset = 96;
    const targetTop = Math.max(
      0,
      rootRef.current.getBoundingClientRect().top + window.scrollY - navOffset,
    );
    if (window.scrollY > targetTop) {
      if (instant) {
        restoreScrollInstant({ scrollY: targetTop });
      } else {
        window.scrollTo({ top: targetTop, behavior: "smooth" });
      }
    }
  };

  const toggle = () => {
    const nextExpanded = !expanded;
    setExpanded(nextExpanded);
    if (nextExpanded) {
      pendingCollapseReturnRef.current = false;
      return;
    }
    const reduced = prefersReducedMotion();
    if (reduced) {
      pendingCollapseReturnRef.current = false;
      requestAnimationFrame(() => scrollToFoldOrigin(true));
      return;
    }
    pendingCollapseReturnRef.current = true;
    scrollToFoldOrigin(false);
  };

  const handleBodyTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (
      !pendingCollapseReturnRef.current ||
      event.target !== bodyRef.current ||
      event.propertyName !== "max-height"
    ) {
      return;
    }
    pendingCollapseReturnRef.current = false;
    scrollToFoldOrigin(prefersReducedMotion());
  };

  const bodyStyle: CSSProperties = canFold
    ? {
        maxHeight: isFolded ? `${collapsedHeight}px` : `${Math.max(measuredHeight, collapsedHeight)}px`,
        "--fold-fade": `${fadeHeight}px`,
      }
    : {};

  return (
    <div ref={rootRef} className={cn("w-full", className)}>
      <div
        id={contentId}
        ref={bodyRef}
        data-folded={isFolded ? "true" : "false"}
        style={bodyStyle}
        onTransitionEnd={handleBodyTransitionEnd}
        className={cn(canFold && "fold-body")}
      >
        {children}
      </div>

      {canFold && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={toggle}
          className={cn(
            "mt-rel-group flex min-h-11 w-full cursor-pointer items-center justify-center gap-rel-tight border border-rule-strong bg-paper px-inset-control-x font-mono text-xs tracking-[0.06em] uppercase text-ink transition-colors hover:border-ink hover:bg-surface-hover",
            buttonClassName,
          )}
        >
          <span>{expanded ? resolvedCloseLabel : openLabel}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          ) : (
            <ChevronDown className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          )}
        </button>
      )}
    </div>
  );
}
