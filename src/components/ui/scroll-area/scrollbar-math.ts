export const END_INSET = 3;
export const MIN_THUMB_LENGTH = 32;
export const MAX_THUMB_RATIO = 0.4;
export const THUMB_EASE_RATE = 14;
export const DOCK_RADIUS = 100;

export interface MatchSnippet {
  prefix: string;
  match: string;
  suffix: string;
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Computes thumb length capped at `maxRatio` of the track (default 40%)
 * with a `minLen` floor (default 32px), clamped to `trackLen` when track is tiny.
 */
export function computeThumbLength(
  trackLen: number,
  viewLen: number,
  contentLen: number,
  minLen = MIN_THUMB_LENGTH,
  maxRatio = MAX_THUMB_RATIO,
): number {
  if (trackLen <= 0 || viewLen <= 0 || contentLen <= 0) return 0;
  const proportional = trackLen * (viewLen / contentLen);
  const cap = Math.min(trackLen, trackLen * maxRatio);
  const floor = Math.min(minLen, trackLen);
  return Math.min(trackLen, Math.min(Math.max(proportional, floor), cap));
}

/**
 * Maps a scroll offset into thumb position along the track, inset by `endInset` at both ends.
 */
export function computeThumbOffset(
  trackLen: number,
  thumbLen: number,
  scrollOffset: number,
  maxScroll: number,
  endInset = END_INSET,
): number {
  const travel = Math.max(0, trackLen - endInset * 2 - thumbLen);
  if (travel <= 0 || maxScroll <= 0) return endInset;
  const ratio = clamp(scrollOffset / maxScroll, 0, 1);
  return endInset + ratio * travel;
}

/**
 * Inverse of `computeThumbOffset`: converts thumb track offset back to scroll offset.
 */
export function computeScrollFromThumbPos(
  thumbOffset: number,
  trackLen: number,
  thumbLen: number,
  maxScroll: number,
  endInset = END_INSET,
): number {
  const travel = Math.max(0, trackLen - endInset * 2 - thumbLen);
  if (travel <= 0 || maxScroll <= 0) return 0;
  const ratio = clamp((thumbOffset - endInset) / travel, 0, 1);
  return ratio * maxScroll;
}

/**
 * Exponential smoothing toward `target` thumb length: current + (target - current) * (1 - e^(-14 * dt)).
 */
export function easeThumbLength(current: number, target: number, dtSeconds: number): number {
  if (dtSeconds <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-THUMB_EASE_RATE * dtSeconds));
}

/**
 * Cubic ease-out curve for track-click paging and match/landmark jumps.
 */
export function easeOutCubic(t: number): number {
  const clamped = clamp(t, 0, 1);
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Dock magnification width for landmark ticks near pointer Y:
 * width = 6 + 20 * k^1.6, where k = max(0, 1 - |pointerY - tickY| / 100).
 */
export function computeDockTickWidth(pointerY: number, tickY: number): number {
  const k = Math.max(0, 1 - Math.abs(pointerY - tickY) / DOCK_RADIUS);
  return 6 + 20 * Math.pow(k, 1.6);
}

function normalizeInlineWhitespace(value: string): string {
  return value.replace(/\s+/g, " ");
}

/**
 * Extracts a match snippet (~30 chars before, ~44 chars after), cutting on word boundaries
 * with "..." where truncated.
 */
export function extractMatchSnippet(
  text: string,
  matchStart: number,
  matchLen: number,
  beforeChars = 30,
  afterChars = 44,
): MatchSnippet {
  const start = clamp(Math.floor(matchStart), 0, text.length);
  const end = clamp(start + Math.max(0, Math.floor(matchLen)), start, text.length);

  let prefixStart = Math.max(0, start - Math.max(0, beforeChars));
  const cutStart = prefixStart > 0;
  if (cutStart && !/\s/.test(text[prefixStart - 1] ?? "") && !/\s/.test(text[prefixStart] ?? "")) {
    const windowBefore = text.slice(prefixStart, start);
    const spaceIdx = windowBefore.search(/\s/);
    if (spaceIdx >= 0 && prefixStart + spaceIdx + 1 < start) {
      prefixStart = prefixStart + spaceIdx + 1;
    }
  }

  let suffixEnd = Math.min(text.length, end + Math.max(0, afterChars));
  const cutEnd = suffixEnd < text.length;
  if (cutEnd && !/\s/.test(text[suffixEnd] ?? "") && !/\s/.test(text[suffixEnd - 1] ?? "")) {
    const windowAfter = text.slice(end, suffixEnd);
    const lastSpace = windowAfter.lastIndexOf(" ");
    const lastWs = Math.max(lastSpace, windowAfter.search(/\s(?=\S*$)/));
    if (lastWs > 0) {
      suffixEnd = end + lastWs;
    }
  }

  const rawPrefix = normalizeInlineWhitespace(text.slice(prefixStart, start));
  const rawMatch = normalizeInlineWhitespace(text.slice(start, end));
  const rawSuffix = normalizeInlineWhitespace(text.slice(end, suffixEnd));

  return {
    prefix: cutStart ? `...${rawPrefix.trimStart()}` : rawPrefix,
    match: rawMatch,
    suffix: cutEnd ? `${rawSuffix.trimEnd()}...` : rawSuffix,
  };
}
