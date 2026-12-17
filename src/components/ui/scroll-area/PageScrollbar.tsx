"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { usePageScrollbarActions, usePageScrollbarState } from "./PageScrollbarContext";
import {
  PageHoverCard,
  PageLandmarkTicks,
  PageSearchMarks,
  type HoverCardPayload,
  type PositionedMark,
  type PositionedTick,
} from "./PageScrollbarOverlays";
import { END_INSET, clamp } from "./scrollbar-math";
import { ACTIVE_LANDMARK_RATIO, usePageRailController } from "./use-page-rail";

const TICK_MIN_INSET = END_INSET + 2;
const MATCH_JUMP_VIEWPORT_RATIO = 0.35;
const FALLBACK_STICKY_TOP = 96;

function readStickyTopOffset(el: HTMLElement): number {
  const scrollMarginTop = Number.parseFloat(window.getComputedStyle(el).scrollMarginTop);
  if (Number.isFinite(scrollMarginTop) && scrollMarginTop > 0) return scrollMarginTop;
  const rootVal = Number.parseFloat(
    window.getComputedStyle(document.documentElement).getPropertyValue("--layout-sticky-top"),
  );
  return Number.isFinite(rootVal) && rootVal > 0 ? rootVal : FALLBACK_STICKY_TOP;
}

export function PageScrollbar() {
  const state = usePageScrollbarState();
  const actions = usePageScrollbarActions();

  const railRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const tickElMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const [positionedMarks, setPositionedMarks] = useState<PositionedMark[]>([]);
  const [positionedTicks, setPositionedTicks] = useState<PositionedTick[]>([]);
  const [activeLandmarkId, setActiveLandmarkId] = useState<string | null>(null);
  const [ticksOpen, setTicksOpen] = useState(false);
  const [hoveredCard, setHoveredCard] = useState<HoverCardPayload | null>(null);

  const ticksPositionsRef = useRef<PositionedTick[]>([]);
  useEffect(() => {
    ticksPositionsRef.current = positionedTicks;
  }, [positionedTicks]);

  const pointerYRef = useRef<number | null>(null);
  const railHoveredRef = useRef(false);
  const ticksHoveredRef = useRef(false);
  const draggingRef = useRef(false);
  const closeTicksTimerRef = useRef<number | null>(null);

  const syncTicksOpen = useCallback((immediate = false) => {
    if (closeTicksTimerRef.current !== null) {
      window.clearTimeout(closeTicksTimerRef.current);
      closeTicksTimerRef.current = null;
    }
    if (railHoveredRef.current || ticksHoveredRef.current || draggingRef.current) {
      setTicksOpen(true);
      return;
    }
    if (immediate) {
      setTicksOpen(false);
      pointerYRef.current = null;
      return;
    }
    closeTicksTimerRef.current = window.setTimeout(() => {
      closeTicksTimerRef.current = null;
      if (!railHoveredRef.current && !ticksHoveredRef.current && !draggingRef.current) {
        setTicksOpen(false);
        pointerYRef.current = null;
        for (const el of tickElMapRef.current.values()) el.style.width = "";
      }
    }, 60);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTicksTimerRef.current !== null) {
        window.clearTimeout(closeTicksTimerRef.current);
      }
    };
  }, []);

  const recomputeOverlayPositions = useCallback(() => {
    if (typeof window === "undefined") return;
    const current = stateRef.current;
    const scrollHeight = Math.max(1, document.documentElement.scrollHeight);
    const usableMax = Math.max(TICK_MIN_INSET, window.innerHeight - TICK_MIN_INSET);
    const span = Math.max(0, usableMax - TICK_MIN_INSET);

    if (current && current.matches.length > 0) {
      const nextMarks: PositionedMark[] = [];
      for (const m of current.matches) {
        if (!m.element.isConnected) continue;
        const rect = m.element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const ratio = clamp((rect.top + window.scrollY + rect.height / 2) / scrollHeight, 0, 1);
        nextMarks.push({ id: m.id, y: TICK_MIN_INSET + ratio * span, tag: m.tag, snippet: m.snippet });
      }
      setPositionedMarks(nextMarks);
    } else {
      setPositionedMarks((prev) => (prev.length === 0 ? prev : []));
    }

    if (current && current.landmarks.length > 0) {
      const nextTicks: PositionedTick[] = [];
      const thresholdY = window.innerHeight * ACTIVE_LANDMARK_RATIO;
      let nextActive: string | null = null;
      for (const lm of current.landmarks) {
        if (!lm.element.isConnected) continue;
        const rect = lm.element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const ratio = clamp((rect.top + window.scrollY) / scrollHeight, 0, 1);
        nextTicks.push({
          id: lm.id,
          y: TICK_MIN_INSET + ratio * span,
          title: lm.title,
          preview: lm.preview,
          tag: lm.tag,
          level: lm.level,
        });
        if (rect.top <= thresholdY) nextActive = lm.id;
      }
      setPositionedTicks(nextTicks);
      setActiveLandmarkId(nextActive ?? nextTicks[0]?.id ?? null);
    } else {
      setPositionedTicks((prev) => (prev.length === 0 ? prev : []));
      setActiveLandmarkId(null);
    }
  }, []);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(recomputeOverlayPositions);
    return () => window.cancelAnimationFrame(frameId);
  }, [state?.matches, state?.landmarks, recomputeOverlayPositions]);

  const clearHoverCard = useCallback(() => setHoveredCard(null), []);

  const { scheduleFrame, jumpToScrollY } = usePageRailController({
    railRef,
    thumbRef,
    bubbleRef,
    stateRef,
    ticksPositionsRef,
    tickElMapRef,
    pointerYRef,
    railHoveredRef,
    draggingRef,
    onActiveLandmarkChange: setActiveLandmarkId,
    onSyncTicksOpen: syncTicksOpen,
    onRecomputePositions: recomputeOverlayPositions,
    onDragStart: clearHoverCard,
  });

  const handleMatchSelect = useCallback(
    (mark: PositionedMark) => {
      const target = state?.matches.find((m) => m.id === mark.id);
      if (!target || !target.element.isConnected) return;
      const elDocY = target.element.getBoundingClientRect().top + window.scrollY;
      jumpToScrollY(elDocY - window.innerHeight * MATCH_JUMP_VIEWPORT_RATIO);
      actions?.setCurrentMatchId(mark.id);
      state?.onMatchSelect?.(mark.id);
    },
    [actions, jumpToScrollY, state],
  );

  const handleTickSelect = useCallback(
    (tick: PositionedTick) => {
      const target = state?.landmarks.find((lm) => lm.id === tick.id);
      if (!target || !target.element.isConnected) return;
      const elDocY = target.element.getBoundingClientRect().top + window.scrollY;
      jumpToScrollY(elDocY - readStickyTopOffset(target.element));
      if (tick.id) window.history.replaceState(null, "", `#${tick.id}`);
    },
    [jumpToScrollY, state],
  );

  return (
    <>
      <div
        ref={railRef}
        aria-hidden="true"
        className="sb-page-rail"
        data-overflow="false"
        data-visible="false"
        data-hovered="false"
        data-dragging="false"
        data-has-marks={positionedMarks.length > 0 ? "true" : "false"}
      >
        <div className="sb-track" />
        <div ref={thumbRef} className="sb-thumb" />
      </div>

      <PageSearchMarks
        marks={positionedMarks}
        currentMatchId={state?.currentMatchId ?? null}
        hoveredId={hoveredCard?.kind === "match" ? hoveredCard.id : null}
        onHover={(mark) =>
          setHoveredCard({
            kind: "match",
            id: mark.id,
            anchorY: mark.y,
            tag: mark.tag,
            snippet: mark.snippet,
          })
        }
        onLeave={(id) =>
          setHoveredCard((prev) => (prev?.kind === "match" && prev.id === id ? null : prev))
        }
        onSelect={handleMatchSelect}
      />

      <PageLandmarkTicks
        ticks={positionedTicks}
        open={ticksOpen}
        activeId={activeLandmarkId}
        hoveredId={hoveredCard?.kind === "landmark" ? hoveredCard.id : null}
        onContainerEnter={(e) => {
          if (e.pointerType === "touch") return;
          ticksHoveredRef.current = true;
          pointerYRef.current = e.clientY;
          syncTicksOpen();
          scheduleFrame();
        }}
        onContainerMove={(e) => {
          if (e.pointerType === "touch") return;
          pointerYRef.current = e.clientY;
          scheduleFrame();
        }}
        onContainerLeave={(e) => {
          if (e.pointerType === "touch") return;
          ticksHoveredRef.current = false;
          setHoveredCard((prev) => (prev?.kind === "landmark" ? null : prev));
          syncTicksOpen();
        }}
        onTickRef={(id, el) => {
          if (el) tickElMapRef.current.set(id, el);
          else tickElMapRef.current.delete(id);
        }}
        onTickHover={(tick) =>
          setHoveredCard({
            kind: "landmark",
            id: tick.id,
            anchorY: tick.y,
            tag: tick.tag,
            title: tick.title,
            preview: tick.preview,
          })
        }
        onTickSelect={handleTickSelect}
      />

      <PageHoverCard card={hoveredCard} />

      <div ref={bubbleRef} aria-hidden="true" className="sb-bubble" data-visible="false" />
    </>
  );
}
