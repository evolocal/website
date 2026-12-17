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
    (ref as { current: T | null }).current = value;
  }
}

export interface ScrollAreaProps {
  axis?: "y" | "x" | "both";
  variant?: "default" | "menu";
  stickyHorizontal?: boolean;
  /** Overlay horizontal rail inside existing bottom padding (e.g., bordered code blocks). */
  insetRail?: boolean;
  surface?: "paper" | "canvas";
  overscrollContain?: boolean;
  /** Add edge clearance padding for rails. Defaults to true for axis="y", false for axis="both". */
  padEdge?: boolean;
  /** Fill constrained parent flex/grid height cleanly. */
  fill?: boolean;
  className?: string;
  viewportClassName?: string;
  viewportStyle?: CSSProperties;
  viewportRef?: Ref<HTMLDivElement>;
  viewportProps?: Omit<ComponentPropsWithoutRef<"div">, "className" | "style" | "children">;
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
