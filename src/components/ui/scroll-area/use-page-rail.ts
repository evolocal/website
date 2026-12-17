"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

import type { PageScrollbarState } from "./PageScrollbarContext";
import type { PositionedTick } from "./PageScrollbarOverlays";
import {
  HIDE_DELAY_MS,
  JUMP_DURATION_MS,
  LENGTH_SETTLE_EPSILON,
  PAGE_DURATION_MS,
  createIdleScrollAnimation,
  scrollbarEngine,
  setWindowScrollInstant,
  startScrollAnimation,
  stepScrollAnimation,
  type ScrollbarEngineTask,
} from "./scrollbar-engine";
import {
  END_INSET,
  clamp,
  computeDockTickWidth,
  computeScrollFromThumbPos,
  computeThumbLength,
  computeThumbOffset,
  easeThumbLength,
} from "./scrollbar-math";

export const ACTIVE_LANDMARK_RATIO = 0.3;

export interface UsePageRailControllerOptions {
  railRef: RefObject<HTMLDivElement | null>;
  thumbRef: RefObject<HTMLDivElement | null>;
  bubbleRef: RefObject<HTMLDivElement | null>;
  stateRef: RefObject<PageScrollbarState | null>;
  ticksPositionsRef: RefObject<PositionedTick[]>;
  tickElMapRef: RefObject<Map<string, HTMLElement>>;
  pointerYRef: RefObject<number | null>;
  railHoveredRef: RefObject<boolean>;
  draggingRef: RefObject<boolean>;
  onActiveLandmarkChange: (id: string | null) => void;
  onSyncTicksOpen: (immediate?: boolean) => void;
  onRecomputePositions: () => void;
  onDragStart: () => void;
}

export function usePageRailController({
  railRef,
  thumbRef,
  bubbleRef,
  stateRef,
  ticksPositionsRef,
  tickElMapRef,
  pointerYRef,
  railHoveredRef,
  draggingRef,
  onActiveLandmarkChange,
  onSyncTicksOpen,
  onRecomputePositions,
  onDragStart,
}: UsePageRailControllerOptions) {
  const animRef = useRef(createIdleScrollAnimation());
  const taskRef = useRef<ScrollbarEngineTask | null>(null);

  useEffect(() => {
    const rail = railRef.current;
    const thumb = thumbRef.current;
    if (!rail || !thumb) return;

    const root = document.documentElement;
    root.dataset.customScrollbar = "true";

    let env = scrollbarEngine.getEnvironment();
    let viewLen = 0;
    let contentLen = 0;
    let maxScroll = 0;
    let scrollY = 0;
    let railLen = 0;
    let hasOverflow = false;
    let currentThumbLen = 0;
    let initializedLen = false;
    let thumbOffset = END_INSET;
    let hideTimer: number | null = null;
    let lastScrollY = window.scrollY;
    let animPendingWrite = false;
    let bubbleLabel: string | null = null;
    let activeLandmarkRead: string | null = null;
    let lastActiveLandmark: string | null = null;

    const clearHideTimer = () => {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
    };

    const scheduleHide = () => {
      clearHideTimer();
      if (railHoveredRef.current || draggingRef.current) return;
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        if (!railHoveredRef.current && !draggingRef.current) rail.dataset.visible = "false";
      }, HIDE_DELAY_MS);
    };

    const bumpActivity = () => {
      rail.dataset.visible = "true";
      scheduleHide();
    };

    const task: ScrollbarEngineTask = {
      read(now) {
        viewLen = window.innerHeight;
        contentLen = root.scrollHeight;
        maxScroll = Math.max(0, contentLen - viewLen);
        hasOverflow = maxScroll > 1;
        railLen = rail.clientHeight || viewLen;

        const animVal = stepScrollAnimation(animRef.current, now);
        if (animVal !== null) {
          scrollY = clamp(animVal, 0, maxScroll);
          animPendingWrite = true;
        } else {
          scrollY = window.scrollY;
          animPendingWrite = false;
        }

        const current = stateRef.current;
        const previewThumbLen =
          currentThumbLen > 0
            ? currentThumbLen
            : computeThumbLength(Math.max(0, railLen - END_INSET * 2), viewLen, contentLen);
        const previewThumbCenter =
          computeThumbOffset(railLen, previewThumbLen, scrollY, maxScroll, END_INSET) +
          previewThumbLen / 2;
        bubbleLabel =
          draggingRef.current && current?.groupResolver
            ? current.groupResolver(clamp(previewThumbCenter, 0, viewLen))
            : null;

        if (current && current.landmarks.length > 0) {
          const threshold = viewLen * ACTIVE_LANDMARK_RATIO;
          let active: string | null = null;
          for (const lm of current.landmarks) {
            if (lm.element.isConnected && lm.element.getBoundingClientRect().top <= threshold) {
              active = lm.id;
            }
          }
          activeLandmarkRead = active ?? current.landmarks[0]?.id ?? null;
        } else {
          activeLandmarkRead = null;
        }
        return true;
      },

      write(_now, dtSeconds) {
        let keepTicking = false;
        const prevOverflow = rail.dataset.overflow === "true";
        rail.dataset.overflow = hasOverflow ? "true" : "false";
        rail.dataset.mode = env.mode;

        if (activeLandmarkRead !== lastActiveLandmark) {
          lastActiveLandmark = activeLandmarkRead;
          onActiveLandmarkChange(activeLandmarkRead);
        }

        if (!hasOverflow) {
          initializedLen = false;
          animRef.current.active = false;
          if (bubbleRef.current) bubbleRef.current.dataset.visible = "false";
          return false;
        }
        if (!prevOverflow && railLen <= 0) return true;

        if (animPendingWrite) {
          setWindowScrollInstant(scrollY);
          animPendingWrite = false;
        }

        const targetThumbLen = computeThumbLength(Math.max(0, railLen - END_INSET * 2), viewLen, contentLen);
        if (!initializedLen || env.reducedMotion) {
          currentThumbLen = targetThumbLen;
          initializedLen = true;
        } else if (Math.abs(targetThumbLen - currentThumbLen) > LENGTH_SETTLE_EPSILON) {
          currentThumbLen = easeThumbLength(currentThumbLen, targetThumbLen, dtSeconds);
          if (Math.abs(targetThumbLen - currentThumbLen) <= LENGTH_SETTLE_EPSILON) {
            currentThumbLen = targetThumbLen;
          } else {
            keepTicking = true;
          }
        } else {
          currentThumbLen = targetThumbLen;
        }

        thumbOffset = computeThumbOffset(railLen, currentThumbLen, scrollY, maxScroll, END_INSET);
        thumb.style.height = `${currentThumbLen}px`;
        thumb.style.transform = `translate3d(0, ${thumbOffset}px, 0)`;

        const bubble = bubbleRef.current;
        if (bubble) {
          if (draggingRef.current && bubbleLabel) {
            const centerY = clamp(thumbOffset + currentThumbLen / 2, 28, Math.max(28, viewLen - 28));
            if (bubble.textContent !== bubbleLabel) bubble.textContent = bubbleLabel;
            bubble.style.top = `${centerY}px`;
            bubble.dataset.visible = "true";
          } else {
            bubble.dataset.visible = "false";
          }
        }

        const py = pointerYRef.current;
        if (py !== null && ticksPositionsRef.current.length > 0) {
          for (const tick of ticksPositionsRef.current) {
            const el = tickElMapRef.current.get(tick.id);
            if (el) el.style.width = `${computeDockTickWidth(py, tick.y).toFixed(2)}px`;
          }
        }

        return keepTicking || animRef.current.active;
      },
    };

    taskRef.current = task;
    const unregisterTask = scrollbarEngine.register(task);
    const unsubEnv = scrollbarEngine.subscribeEnvironment((nextEnv) => {
      env = nextEnv;
      rail.dataset.mode = env.mode;
      scrollbarEngine.schedule(task);
    });

    const onScroll = () => {
      if (Math.abs(window.scrollY - lastScrollY) > 0.5) {
        lastScrollY = window.scrollY;
        bumpActivity();
      }
      scrollbarEngine.schedule(task);
    };
    const onUserInterrupt = () => {
      if (animRef.current.active) animRef.current.active = false;
    };
    const onResize = () => {
      onRecomputePositions();
      scrollbarEngine.schedule(task);
    };

    let dragPointerId: number | null = null;
    let dragStartClientY = 0;
    let dragStartThumbOffset = 0;

    const onRailEnter = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      railHoveredRef.current = true;
      rail.dataset.hovered = "true";
      rail.dataset.visible = "true";
      pointerYRef.current = e.clientY;
      clearHideTimer();
      onSyncTicksOpen();
      scrollbarEngine.schedule(task);
    };
    const onRailMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointerYRef.current = e.clientY;
      if (draggingRef.current && e.pointerId === dragPointerId) {
        const nextThumb = dragStartThumbOffset + (e.clientY - dragStartClientY);
        setWindowScrollInstant(
          computeScrollFromThumbPos(nextThumb, railLen, currentThumbLen, maxScroll, END_INSET),
        );
      }
      scrollbarEngine.schedule(task);
    };
    const onRailLeave = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      railHoveredRef.current = false;
      rail.dataset.hovered = "false";
      if (!draggingRef.current) scheduleHide();
      onSyncTicksOpen();
    };
    const onRailDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === "touch") return;
      e.preventDefault();
      animRef.current.active = false;
      const pointerPos = e.clientY - rail.getBoundingClientRect().top;
      const onThumb =
        e.target === thumb || (pointerPos >= thumbOffset && pointerPos <= thumbOffset + currentThumbLen);

      if (onThumb) {
        dragPointerId = e.pointerId;
        dragStartClientY = e.clientY;
        dragStartThumbOffset = thumbOffset;
        draggingRef.current = true;
        rail.dataset.dragging = "true";
        rail.dataset.visible = "true";
        clearHideTimer();
        onDragStart();
        onSyncTicksOpen();
        rail.setPointerCapture?.(e.pointerId);
        scrollbarEngine.schedule(task);
        return;
      }

      const direction = pointerPos < thumbOffset ? -1 : 1;
      const target = clamp(window.scrollY + direction * viewLen * 0.9, 0, maxScroll);
      const immediate = startScrollAnimation(
        animRef.current,
        window.scrollY,
        target,
        PAGE_DURATION_MS,
        env.reducedMotion,
      );
      bumpActivity();
      if (immediate !== null) setWindowScrollInstant(immediate);
      scrollbarEngine.schedule(task);
    };
    const endDrag = (e: PointerEvent) => {
      if (!draggingRef.current || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
      draggingRef.current = false;
      dragPointerId = null;
      rail.dataset.dragging = "false";
      if (rail.hasPointerCapture?.(e.pointerId)) rail.releasePointerCapture(e.pointerId);
      if (!railHoveredRef.current) scheduleHide();
      onSyncTicksOpen();
      scrollbarEngine.schedule(task);
    };

    rail.addEventListener("pointerenter", onRailEnter);
    rail.addEventListener("pointermove", onRailMove);
    rail.addEventListener("pointerleave", onRailLeave);
    rail.addEventListener("pointerdown", onRailDown);
    rail.addEventListener("pointerup", endDrag);
    rail.addEventListener("pointercancel", endDrag);
    rail.addEventListener("lostpointercapture", endDrag);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onUserInterrupt, { passive: true });
    window.addEventListener("touchstart", onUserInterrupt, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(root);
    if (document.body) resizeObserver.observe(document.body);

    rail.dataset.mode = env.mode;
    scrollbarEngine.schedule(task);

    return () => {
      clearHideTimer();
      rail.removeEventListener("pointerenter", onRailEnter);
      rail.removeEventListener("pointermove", onRailMove);
      rail.removeEventListener("pointerleave", onRailLeave);
      rail.removeEventListener("pointerdown", onRailDown);
      rail.removeEventListener("pointerup", endDrag);
      rail.removeEventListener("pointercancel", endDrag);
      rail.removeEventListener("lostpointercapture", endDrag);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onUserInterrupt);
      window.removeEventListener("touchstart", onUserInterrupt);
      window.removeEventListener("resize", onResize);
      resizeObserver.disconnect();
      unsubEnv();
      unregisterTask();
      taskRef.current = null;
      delete root.dataset.customScrollbar;
    };
  }, [
    railRef,
    thumbRef,
    bubbleRef,
    stateRef,
    ticksPositionsRef,
    tickElMapRef,
    pointerYRef,
    railHoveredRef,
    draggingRef,
    onActiveLandmarkChange,
    onSyncTicksOpen,
    onRecomputePositions,
    onDragStart,
  ]);

  const scheduleFrame = useCallback(() => {
    if (taskRef.current) scrollbarEngine.schedule(taskRef.current);
  }, []);

  const jumpToScrollY = useCallback((targetY: number) => {
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const immediate = startScrollAnimation(
      animRef.current,
      window.scrollY,
      clamp(targetY, 0, maxScroll),
      JUMP_DURATION_MS,
      scrollbarEngine.getEnvironment().reducedMotion,
    );
    if (immediate !== null) setWindowScrollInstant(immediate);
    if (taskRef.current) scrollbarEngine.schedule(taskRef.current);
  }, []);

  return { scheduleFrame, jumpToScrollY };
}
