"use client";

import { useEffect, type RefObject } from "react";

import {
  HIDE_DELAY_MS,
  LENGTH_SETTLE_EPSILON,
  PAGE_DURATION_MS,
  createIdleScrollAnimation,
  scrollbarEngine,
  setElementScrollInstant,
  startScrollAnimation,
  stepScrollAnimation,
  type ScrollAxis,
  type ScrollbarEngineTask,
} from "./scrollbar-engine";
import {
  END_INSET,
  clamp,
  computeScrollFromThumbPos,
  computeThumbLength,
  computeThumbOffset,
  easeThumbLength,
} from "./scrollbar-math";

interface AxisState {
  hasOverflow: boolean;
  viewLen: number;
  contentLen: number;
  scrollOffset: number;
  maxScroll: number;
  railLen: number;
  targetThumbLen: number;
  currentThumbLen: number;
  initializedLen: boolean;
  thumbOffset: number;
  hovered: boolean;
  dragging: boolean;
  stuck: boolean;
  visible: boolean;
  hideTimer: number | null;
  anim: ReturnType<typeof createIdleScrollAnimation>;
  animPendingWrite: boolean;
}

function createAxisState(): AxisState {
  return {
    hasOverflow: false,
    viewLen: 0,
    contentLen: 0,
    scrollOffset: 0,
    maxScroll: 0,
    railLen: 0,
    targetThumbLen: 0,
    currentThumbLen: 0,
    initializedLen: false,
    thumbOffset: END_INSET,
    hovered: false,
    dragging: false,
    stuck: false,
    visible: false,
    hideTimer: null,
    anim: createIdleScrollAnimation(),
    animPendingWrite: false,
  };
}

interface ScrollbarVerticalRailRefs {
  rootRef?: RefObject<HTMLElement | null>;
  railYRef?: RefObject<HTMLElement | null>;
  thumbYRef?: RefObject<HTMLElement | null>;
}

interface ScrollbarHorizontalRailRefs {
  railXRef?: RefObject<HTMLElement | null>;
  thumbXRef?: RefObject<HTMLElement | null>;
}

interface ScrollbarBehaviourOptions {
  stickyHorizontal?: boolean;
  listenInput?: boolean;
}

export interface UseElementScrollbarOptions
  extends ScrollbarVerticalRailRefs,
    ScrollbarHorizontalRailRefs,
    ScrollbarBehaviourOptions {
  viewportRef: RefObject<HTMLElement | null>;
  axis: "y" | "x" | "both";
}

export function useElementScrollbar({
  viewportRef,
  rootRef,
  railYRef,
  thumbYRef,
  railXRef,
  thumbXRef,
  axis,
  stickyHorizontal = false,
  listenInput = false,
}: UseElementScrollbarOptions): void {
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const enableY = axis === "y" || axis === "both";
    const enableX = axis === "x" || axis === "both";
    const stateY = createAxisState();
    const stateX = createAxisState();

    let env = scrollbarEngine.getEnvironment();
    let lastScrollTop = viewport.scrollTop;
    let lastScrollLeft = viewport.scrollLeft;

    const getRail = (a: ScrollAxis) => (a === "y" ? railYRef?.current ?? null : railXRef?.current ?? null);
    const getThumb = (a: ScrollAxis) => (a === "y" ? thumbYRef?.current ?? null : thumbXRef?.current ?? null);
    const getState = (a: ScrollAxis) => (a === "y" ? stateY : stateX);

    const applyModeAttrs = () => {
      for (const a of ["y", "x"] as const) {
        const rail = getRail(a);
        if (rail) rail.dataset.mode = env.mode;
      }
    };

    const clearHideTimer = (st: AxisState) => {
      if (st.hideTimer !== null) {
        window.clearTimeout(st.hideTimer);
        st.hideTimer = null;
      }
    };

    const scheduleHide = (a: ScrollAxis) => {
      const st = getState(a);
      clearHideTimer(st);
      if (st.hovered || st.dragging) return;
      st.hideTimer = window.setTimeout(() => {
        st.hideTimer = null;
        if (st.hovered || st.dragging) return;
        st.visible = false;
        const rail = getRail(a);
        if (rail) rail.dataset.visible = "false";
      }, HIDE_DELAY_MS);
    };

    const bumpActivity = (a: ScrollAxis) => {
      const st = getState(a);
      st.visible = true;
      const rail = getRail(a);
      if (rail) rail.dataset.visible = "true";
      scheduleHide(a);
    };

    const task: ScrollbarEngineTask = {
      read(now) {
        const el = viewportRef.current;
        if (!el) return false;

        if (enableY) {
          const rail = getRail("y");
          stateY.viewLen = el.clientHeight;
          stateY.contentLen = el.scrollHeight;
          stateY.maxScroll = Math.max(0, stateY.contentLen - stateY.viewLen);
          stateY.hasOverflow = stateY.maxScroll > 1;
          const animVal = stepScrollAnimation(stateY.anim, now);
          if (animVal !== null) {
            stateY.scrollOffset = clamp(animVal, 0, stateY.maxScroll);
            stateY.animPendingWrite = true;
          } else {
            stateY.scrollOffset = el.scrollTop;
            stateY.animPendingWrite = false;
          }
          stateY.railLen = rail ? rail.clientHeight : 0;
        }

        if (enableX) {
          const rail = getRail("x");
          stateX.viewLen = el.clientWidth;
          stateX.contentLen = el.scrollWidth;
          stateX.maxScroll = Math.max(0, stateX.contentLen - stateX.viewLen);
          stateX.hasOverflow = stateX.maxScroll > 1;
          const animVal = stepScrollAnimation(stateX.anim, now);
          if (animVal !== null) {
            stateX.scrollOffset = clamp(animVal, 0, stateX.maxScroll);
            stateX.animPendingWrite = true;
          } else {
            stateX.scrollOffset = el.scrollLeft;
            stateX.animPendingWrite = false;
          }
          stateX.railLen = rail ? rail.clientWidth : 0;

          if (stickyHorizontal && rail && rootRef?.current && stateX.hasOverflow) {
            const railRect = rail.getBoundingClientRect();
            const rootRect = rootRef.current.getBoundingClientRect();
            stateX.stuck = railRect.height > 0 && rootRect.bottom - railRect.bottom > 3;
          } else {
            stateX.stuck = false;
          }
        }

        return true;
      },

      write(_, dtSeconds) {
        const el = viewportRef.current;
        if (!el) return false;

        let keepTicking = false;

        const updateAxis = (a: ScrollAxis, st: AxisState) => {
          const rail = getRail(a);
          const thumb = getThumb(a);
          if (!rail || !thumb) return;

          const prevOverflow = rail.dataset.overflow === "true";
          rail.dataset.overflow = st.hasOverflow ? "true" : "false";
          rail.dataset.mode = env.mode;

          if (a === "x" && stickyHorizontal) {
            rail.dataset.stuck = st.stuck ? "true" : "false";
          }

          if (!st.hasOverflow) {
            st.initializedLen = false;
            st.anim.active = false;
            return;
          }

          if (!prevOverflow && st.railLen <= 0) {
            keepTicking = true;
            return;
          }

          if (st.animPendingWrite) {
            setElementScrollInstant(el, a, st.scrollOffset);
            st.animPendingWrite = false;
          }

          const usableTrack = Math.max(0, st.railLen - END_INSET * 2);
          st.targetThumbLen = computeThumbLength(usableTrack, st.viewLen, st.contentLen);

          if (!st.initializedLen || env.reducedMotion) {
            st.currentThumbLen = st.targetThumbLen;
            st.initializedLen = true;
          } else if (Math.abs(st.targetThumbLen - st.currentThumbLen) > LENGTH_SETTLE_EPSILON) {
            st.currentThumbLen = easeThumbLength(st.currentThumbLen, st.targetThumbLen, dtSeconds);
            if (Math.abs(st.targetThumbLen - st.currentThumbLen) <= LENGTH_SETTLE_EPSILON) {
              st.currentThumbLen = st.targetThumbLen;
            } else {
              keepTicking = true;
            }
          } else {
            st.currentThumbLen = st.targetThumbLen;
          }

          st.thumbOffset = computeThumbOffset(
            st.railLen,
            st.currentThumbLen,
            st.scrollOffset,
            st.maxScroll,
            END_INSET,
          );

          if (a === "y") {
            thumb.style.height = `${st.currentThumbLen}px`;
            thumb.style.transform = `translate3d(0, ${st.thumbOffset}px, 0)`;
          } else {
            thumb.style.width = `${st.currentThumbLen}px`;
            thumb.style.transform = `translate3d(${st.thumbOffset}px, 0, 0)`;
          }

          if (st.anim.active) {
            keepTicking = true;
          }
        };

        if (enableY) updateAxis("y", stateY);
        if (enableX) updateAxis("x", stateX);

        return keepTicking;
      },
    };

    const unregisterTask = scrollbarEngine.register(task);
    const unsubEnv = scrollbarEngine.subscribeEnvironment((nextEnv) => {
      env = nextEnv;
      applyModeAttrs();
      scrollbarEngine.schedule(task);
    });

    const onScroll = () => {
      const nextTop = viewport.scrollTop;
      const nextLeft = viewport.scrollLeft;
      if (enableY && Math.abs(nextTop - lastScrollTop) > 0.5) {
        lastScrollTop = nextTop;
        bumpActivity("y");
      }
      if (enableX && Math.abs(nextLeft - lastScrollLeft) > 0.5) {
        lastScrollLeft = nextLeft;
        bumpActivity("x");
      }
      scrollbarEngine.schedule(task);
    };

    const onUserWheelOrTouch = () => {
      if (stateY.anim.active) stateY.anim.active = false;
      if (stateX.anim.active) stateX.anim.active = false;
    };

    const onInput = () => {
      scrollbarEngine.schedule(task);
    };

    const bindRailInteractions = (a: ScrollAxis) => {
      const rail = getRail(a);
      const thumb = getThumb(a);
      if (!rail || !thumb) return () => {};
      const st = getState(a);

      let dragPointerId: number | null = null;
      let dragStartClient = 0;
      let dragStartThumbOffset = 0;

      const onPointerEnter = (e: PointerEvent) => {
        if (e.pointerType === "touch") return;
        st.hovered = true;
        rail.dataset.hovered = "true";
        rail.dataset.visible = "true";
        clearHideTimer(st);
        scrollbarEngine.schedule(task);
      };

      const onPointerLeave = (e: PointerEvent) => {
        if (e.pointerType === "touch") return;
        st.hovered = false;
        rail.dataset.hovered = "false";
        if (!st.dragging) scheduleHide(a);
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0 || e.pointerType === "touch") return;
        e.preventDefault();
        st.anim.active = false;

        const railRect = rail.getBoundingClientRect();
        const pointerPos = a === "y" ? e.clientY - railRect.top : e.clientX - railRect.left;
        const onThumb =
          e.target === thumb ||
          (pointerPos >= st.thumbOffset && pointerPos <= st.thumbOffset + st.currentThumbLen);

        if (onThumb) {
          dragPointerId = e.pointerId;
          dragStartClient = a === "y" ? e.clientY : e.clientX;
          dragStartThumbOffset = st.thumbOffset;
          st.dragging = true;
          rail.dataset.dragging = "true";
          rail.dataset.visible = "true";
          clearHideTimer(st);
          rail.setPointerCapture?.(e.pointerId);
          return;
        }

        const direction = pointerPos < st.thumbOffset ? -1 : 1;
        const currentScroll = a === "y" ? viewport.scrollTop : viewport.scrollLeft;
        const target = clamp(currentScroll + direction * st.viewLen * 0.9, 0, st.maxScroll);
        const immediate = startScrollAnimation(
          st.anim,
          currentScroll,
          target,
          PAGE_DURATION_MS,
          env.reducedMotion,
        );
        bumpActivity(a);
        if (immediate !== null) {
          setElementScrollInstant(viewport, a, immediate);
        }
        scrollbarEngine.schedule(task);
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!st.dragging || e.pointerId !== dragPointerId) return;
        const delta = (a === "y" ? e.clientY : e.clientX) - dragStartClient;
        const nextThumbPos = dragStartThumbOffset + delta;
        const nextScroll = computeScrollFromThumbPos(
          nextThumbPos,
          st.railLen,
          st.currentThumbLen,
          st.maxScroll,
          END_INSET,
        );
        setElementScrollInstant(viewport, a, nextScroll);
        scrollbarEngine.schedule(task);
      };

      const endDrag = (e: PointerEvent) => {
        if (!st.dragging || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
        st.dragging = false;
        dragPointerId = null;
        rail.dataset.dragging = "false";
        if (rail.hasPointerCapture?.(e.pointerId)) {
          rail.releasePointerCapture(e.pointerId);
        }
        if (!st.hovered) scheduleHide(a);
        scrollbarEngine.schedule(task);
      };

      rail.addEventListener("pointerenter", onPointerEnter);
      rail.addEventListener("pointerleave", onPointerLeave);
      rail.addEventListener("pointerdown", onPointerDown);
      rail.addEventListener("pointermove", onPointerMove);
      rail.addEventListener("pointerup", endDrag);
      rail.addEventListener("pointercancel", endDrag);
      rail.addEventListener("lostpointercapture", endDrag);

      return () => {
        rail.removeEventListener("pointerenter", onPointerEnter);
        rail.removeEventListener("pointerleave", onPointerLeave);
        rail.removeEventListener("pointerdown", onPointerDown);
        rail.removeEventListener("pointermove", onPointerMove);
        rail.removeEventListener("pointerup", endDrag);
        rail.removeEventListener("pointercancel", endDrag);
        rail.removeEventListener("lostpointercapture", endDrag);
      };
    };

    const unbindY = enableY ? bindRailInteractions("y") : () => {};
    const unbindX = enableX ? bindRailInteractions("x") : () => {};

    viewport.addEventListener("scroll", onScroll, { passive: true });
    viewport.addEventListener("wheel", onUserWheelOrTouch, { passive: true });
    viewport.addEventListener("touchstart", onUserWheelOrTouch, { passive: true });
    if (listenInput) {
      viewport.addEventListener("input", onInput);
    }

    const observedChildren = new Set<Element>();
    const resizeObserver = new ResizeObserver(() => {
      scrollbarEngine.schedule(task);
    });
    resizeObserver.observe(viewport);
    const syncObservedChildren = () => {
      for (const child of observedChildren) {
        if (child.parentElement !== viewport) {
          resizeObserver.unobserve(child);
          observedChildren.delete(child);
        }
      }
      for (const child of Array.from(viewport.children)) {
        if (!observedChildren.has(child)) {
          resizeObserver.observe(child);
          observedChildren.add(child);
        }
      }
    };
    syncObservedChildren();

    const mutationObserver = new MutationObserver(() => {
      syncObservedChildren();
      scrollbarEngine.schedule(task);
    });
    mutationObserver.observe(viewport, { childList: true });

    const onWindowScrollOrResize = () => {
      scrollbarEngine.schedule(task);
    };
    if (stickyHorizontal) {
      window.addEventListener("scroll", onWindowScrollOrResize, { passive: true });
      window.addEventListener("resize", onWindowScrollOrResize, { passive: true });
    }

    applyModeAttrs();
    scrollbarEngine.schedule(task);

    return () => {
      clearHideTimer(stateY);
      clearHideTimer(stateX);
      unbindY();
      unbindX();
      viewport.removeEventListener("scroll", onScroll);
      viewport.removeEventListener("wheel", onUserWheelOrTouch);
      viewport.removeEventListener("touchstart", onUserWheelOrTouch);
      if (listenInput) {
        viewport.removeEventListener("input", onInput);
      }
      if (stickyHorizontal) {
        window.removeEventListener("scroll", onWindowScrollOrResize);
        window.removeEventListener("resize", onWindowScrollOrResize);
      }
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      unsubEnv();
      unregisterTask();
    };
  }, [viewportRef, rootRef, railYRef, thumbYRef, railXRef, thumbXRef, axis, stickyHorizontal, listenInput]);
}
