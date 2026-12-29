"use client";

import {
  useCallback,
  useRef,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";

import { cn } from "@/lib/utils";

import { useElementScrollbar } from "./use-rail-controller";

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(value);
  } else {
    ref.current = value;
  }
}

interface ScrollAreaLayoutProps {
  axis?: "y" | "x" | "both";
  variant?: "default" | "menu";
  stickyHorizontal?: boolean;
}

interface ScrollAreaChromeProps {
  insetRail?: boolean;
  surface?: "paper" | "canvas";
  overscrollContain?: boolean;
}

interface ScrollAreaEdgeProps {
  padEdge?: boolean;
  fill?: boolean;
  className?: string;
}

interface ScrollAreaViewportProps {
  viewportClassName?: string;
  viewportStyle?: CSSProperties;
  viewportRef?: Ref<HTMLDivElement>;
}

interface ScrollAreaAccessProps {
  label?: string;
}

interface ScrollAreaViewportPassthroughProps {
  viewportProps?: Omit<ComponentPropsWithoutRef<"div">, "className" | "style" | "children">;
}

export interface ScrollAreaProps
  extends ScrollAreaLayoutProps,
    ScrollAreaChromeProps,
    ScrollAreaEdgeProps,
    ScrollAreaViewportProps,
    ScrollAreaAccessProps,
    ScrollAreaViewportPassthroughProps {
  children: ReactNode;
}

export function ScrollArea({
  axis = "y",
  variant = "default",
  stickyHorizontal = false,
  insetRail = false,
  surface = "paper",
  overscrollContain = false,
  padEdge,
  fill = false,
  className,
  viewportClassName,
  viewportStyle,
  viewportRef,
  label,
  viewportProps,
  children,
}: ScrollAreaProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const internalViewportRef = useRef<HTMLDivElement>(null);
  const railYRef = useRef<HTMLDivElement>(null);
  const thumbYRef = useRef<HTMLDivElement>(null);
  const railXRef = useRef<HTMLDivElement>(null);
  const thumbXRef = useRef<HTMLDivElement>(null);

  const setViewportNode = useCallback(
    (node: HTMLDivElement | null) => {
      internalViewportRef.current = node;
      assignRef(viewportRef, node);
    },
    [viewportRef],
  );

  useElementScrollbar({
    viewportRef: internalViewportRef,
    rootRef,
    railYRef,
    thumbYRef,
    railXRef,
    thumbXRef,
    axis,
    stickyHorizontal: axis === "x" && stickyHorizontal,
  });

  const enableY = axis === "y" || axis === "both";
  const enableX = axis === "x" || axis === "both";
  const shouldPadEdge = padEdge ?? axis === "y";

  const viewportAxisClass =
    axis === "y"
      ? "sb-viewport--y"
      : axis === "x"
        ? "sb-viewport--x"
        : "sb-viewport--both";

  const edgePadClass = shouldPadEdge
    ? axis === "y"
      ? variant === "menu"
        ? "sb-viewport--menu"
        : "sb-viewport--pad-y"
      : axis === "both"
        ? "sb-viewport--pad-both"
        : undefined
    : undefined;

  return (
    <div
      ref={rootRef}
      data-sb-surface={surface === "canvas" ? "canvas" : undefined}
      className={cn("sb-root", fill && "sb-root--fill", className)}
    >
      <div
        tabIndex={0}
        role="region"
        aria-label={label ?? "Scrollable content"}
        {...viewportProps}
        ref={setViewportNode}
        style={viewportStyle}
        className={cn(
          "sb-viewport",
          viewportAxisClass,
          overscrollContain && "sb-viewport--contain",
          edgePadClass,
          viewportClassName,
        )}
      >
        {children}
      </div>

      {enableY && (
        <div
          ref={railYRef}
          aria-hidden="true"
          className="sb-rail sb-rail--y"
          data-overflow="false"
          data-visible="false"
          data-hovered="false"
          data-dragging="false"
          data-variant={variant}
          data-both={axis === "both" ? "true" : undefined}
        >
          <div className="sb-track" />
          <div ref={thumbYRef} className="sb-thumb" />
        </div>
      )}

      {enableX &&
        (axis === "x" && stickyHorizontal ? (
          <div
            ref={railXRef}
            aria-hidden="true"
            className={cn("sb-sticky-rail", insetRail && "sb-sticky-rail--inset")}
            data-overflow="false"
            data-visible="false"
            data-hovered="false"
            data-dragging="false"
            data-stuck="false"
          >
            <div className="sb-track" />
            <div ref={thumbXRef} className="sb-thumb" />
          </div>
        ) : (
          <div
            ref={railXRef}
            aria-hidden="true"
            className={cn("sb-rail sb-rail--x", axis === "x" && !insetRail && "sb-rail--x-lane")}
            data-overflow="false"
            data-visible="false"
            data-hovered="false"
            data-dragging="false"
            data-both={axis === "both" ? "true" : undefined}
          >
            <div className="sb-track" />
            <div ref={thumbXRef} className="sb-thumb" />
          </div>
        ))}
    </div>
  );
}

export interface TextareaScrollWrapperProps extends ComponentProps<"textarea"> {
  wrapperClassName?: string;
}

export function TextareaScrollWrapper({
  wrapperClassName,
  className,
  ref,
  ...props
}: TextareaScrollWrapperProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const railYRef = useRef<HTMLSpanElement>(null);
  const thumbYRef = useRef<HTMLSpanElement>(null);

  const setTextareaNode = useCallback(
    (node: HTMLTextAreaElement | null) => {
      internalRef.current = node;
      assignRef(ref, node);
    },
    [ref],
  );

  useElementScrollbar({
    viewportRef: internalRef,
    railYRef,
    thumbYRef,
    axis: "y",
    listenInput: true,
  });

  return (
    <span className={cn("sb-textarea-root", wrapperClassName)}>
      <textarea
        {...props}
        ref={setTextareaNode}
        className={cn("sb-viewport sb-textarea-viewport pr-4", className)}
      />
      <span
        ref={railYRef}
        aria-hidden="true"
        className="sb-rail sb-rail--y"
        data-overflow="false"
        data-visible="false"
        data-hovered="false"
        data-dragging="false"
        data-variant="default"
      >
        <span className="sb-track" />
        <span ref={thumbYRef} className="sb-thumb" />
      </span>
    </span>
  );
}
