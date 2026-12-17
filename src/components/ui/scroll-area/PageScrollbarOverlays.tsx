"use client";

import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

import { clamp, type MatchSnippet } from "./scrollbar-math";

export interface PositionedMark {
  id: string;
  y: number;
  tag?: string;
  snippet: MatchSnippet;
}

export interface PositionedTick {
  id: string;
  y: number;
  title: string;
  preview?: string;
  tag?: string;
  level?: number;
}

export type HoverCardPayload =
  | {
      kind: "match";
      id: string;
      anchorY: number;
      tag?: string;
      snippet: MatchSnippet;
    }
  | {
      kind: "landmark";
      id: string;
      anchorY: number;
      tag?: string;
      title: string;
      preview?: string;
    };

export function PageSearchMarks({
  marks,
  currentMatchId,
  hoveredId,
  onHover,
  onLeave,
  onSelect,
}: {
  marks: readonly PositionedMark[];
  currentMatchId: string | null;
  hoveredId: string | null;
  onHover: (mark: PositionedMark) => void;
  onLeave: (id: string) => void;
  onSelect: (mark: PositionedMark) => void;
}) {
  if (marks.length === 0) return null;

  return (
    <div aria-hidden="true" className="sb-marks">
      {marks.map((mark) => (
        <span
          key={mark.id}
          role="presentation"
          aria-hidden="true"
          className="sb-mark"
          data-current={currentMatchId === mark.id ? "true" : "false"}
          data-hovered={hoveredId === mark.id ? "true" : "false"}
          style={{ top: `${mark.y}px` }}
          onPointerDown={(e) => {
            if (e.pointerType !== "touch") e.preventDefault();
          }}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") onHover(mark);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType !== "touch") onLeave(mark.id);
          }}
          onClick={() => onSelect(mark)}
        />
      ))}
    </div>
  );
}

export function PageLandmarkTicks({
  ticks,
  open,
  activeId,
  hoveredId,
  onContainerEnter,
  onContainerMove,
  onContainerLeave,
  onTickRef,
  onTickHover,
  onTickSelect,
}: {
  ticks: readonly PositionedTick[];
  open: boolean;
  activeId: string | null;
  hoveredId: string | null;
  onContainerEnter: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onContainerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onContainerLeave: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onTickRef: (id: string, el: HTMLElement | null) => void;
  onTickHover: (tick: PositionedTick) => void;
  onTickSelect: (tick: PositionedTick) => void;
}) {
  if (ticks.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="sb-ticks"
      data-open={open ? "true" : "false"}
      onPointerEnter={onContainerEnter}
      onPointerMove={onContainerMove}
      onPointerLeave={onContainerLeave}
    >
      {ticks.map((tick, idx) => (
        <span
          key={tick.id}
          ref={(el) => onTickRef(tick.id, el)}
          role="presentation"
          aria-hidden="true"
          className="sb-tick"
          data-active={activeId === tick.id ? "true" : "false"}
          data-hovered={hoveredId === tick.id ? "true" : "false"}
          style={{ top: `${tick.y}px`, "--sb-tick-idx": idx } as CSSProperties}
          onPointerDown={(e) => {
            if (e.pointerType !== "touch") e.preventDefault();
          }}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") onTickHover(tick);
          }}
          onClick={() => onTickSelect(tick)}
        />
      ))}
    </div>
  );
}

export function PageHoverCard({ card }: { card: HoverCardPayload | null }) {
  const cardRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el || !card) return;
    const height = el.offsetHeight || 96;
    const maxTop = Math.max(16, window.innerHeight - height - 16);
    el.style.top = `${clamp(card.anchorY - height / 2, 16, maxTop)}px`;
  }, [card]);

  if (!card) return null;

  return (
    <div
      ref={cardRef}
      aria-hidden="true"
      className="sb-card"
      style={{ top: `${Math.max(16, card.anchorY - 48)}px` }}
    >
      {card.tag && <span className="sb-card__tag">{card.tag}</span>}
      {card.kind === "match" ? (
        <p className="sb-card__snippet">
          {card.snippet.prefix}
          <mark className="sb-card__highlight">{card.snippet.match}</mark>
          {card.snippet.suffix}
        </p>
      ) : (
        <>
          <p className="sb-card__title">{card.title}</p>
          {card.preview && <p className="sb-card__preview">{card.preview}</p>}
        </>
      )}
    </div>
  );
}
