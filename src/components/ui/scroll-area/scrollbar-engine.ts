"use client";

import { easeOutCubic } from "./scrollbar-math";

export type ScrollbarVisibilityMode = "always" | "when-scrolling";
export type ScrollAxis = "x" | "y";

export const HIDE_DELAY_MS = 800;
export const PAGE_DURATION_MS = 260;
export const JUMP_DURATION_MS = 420;
export const LENGTH_SETTLE_EPSILON = 0.25;

export interface ScrollbarEnvironment {
  mode: ScrollbarVisibilityMode;
  reducedMotion: boolean;
  forcedColors: boolean;
}

export interface ScrollbarEngineTask {
  /** Phase 1 (DOM reads only). Return true if `write` should run this frame. */
  read(now: number, dtSeconds: number): boolean;
  /** Phase 2 (DOM writes only). Return true to keep ticking on the next frame. */
  write(now: number, dtSeconds: number): boolean;
}

type EnvListener = (env: ScrollbarEnvironment) => void;

function probeOsScrollbarMode(): ScrollbarVisibilityMode {
  if (typeof document === "undefined" || !document.body) return "when-scrolling";
  const probe = document.createElement("div");
  probe.style.position = "fixed";
  probe.style.top = "-9999px";
  probe.style.left = "-9999px";
  probe.style.width = "100px";
  probe.style.height = "100px";
  probe.style.overflow = "scroll";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  document.body.appendChild(probe);
  const gutter = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return gutter > 0 ? "always" : "when-scrolling";
}

class ScrollbarEngine {
  private readonly tasks = new Set<ScrollbarEngineTask>();
  private readonly dirtyTasks = new Set<ScrollbarEngineTask>();
  private readonly envListeners = new Set<EnvListener>();

  private rafId: number | null = null;
  private lastTimestamp = 0;

  private env: ScrollbarEnvironment = {
    mode: "when-scrolling",
    reducedMotion: false,
    forcedColors: false,
  };
  private envInitialized = false;
  private reducedMotionQuery: MediaQueryList | null = null;
  private forcedColorsQuery: MediaQueryList | null = null;

  private readonly handleFrame = (now: number) => {
    this.rafId = null;
    const dtSeconds =
      this.lastTimestamp > 0 ? Math.min(0.1, Math.max(0, (now - this.lastTimestamp) / 1000)) : 1 / 60;
    this.lastTimestamp = now;

    const batch = [...this.dirtyTasks];
    this.dirtyTasks.clear();

    const writable: ScrollbarEngineTask[] = [];
    for (const task of batch) {
      if (!this.tasks.has(task)) continue;
      if (task.read(now, dtSeconds)) {
        writable.push(task);
      }
    }

    for (const task of writable) {
      if (!this.tasks.has(task)) continue;
      const keepTicking = task.write(now, dtSeconds);
      if (keepTicking) {
        this.dirtyTasks.add(task);
      }
    }

    if (this.dirtyTasks.size > 0) {
      this.rafId = window.requestAnimationFrame(this.handleFrame);
    } else {
      this.lastTimestamp = 0;
    }
  };

  private readonly handleEnvRecheck = () => {
    if (typeof window === "undefined") return;
    const next: ScrollbarEnvironment = {
      mode: probeOsScrollbarMode(),
      reducedMotion: this.reducedMotionQuery?.matches ?? false,
      forcedColors: this.forcedColorsQuery?.matches ?? false,
    };
    if (
      next.mode === this.env.mode &&
      next.reducedMotion === this.env.reducedMotion &&
      next.forcedColors === this.env.forcedColors
    ) {
      return;
    }
    this.env = next;
    for (const listener of this.envListeners) {
      listener(next);
    }
    for (const task of this.tasks) {
      this.schedule(task);
    }
  };

  private ensureEnvListeners() {
    if (this.envInitialized || typeof window === "undefined") return;
    this.envInitialized = true;
    this.reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.forcedColorsQuery = window.matchMedia("(forced-colors: active)");
    this.env = {
      mode: probeOsScrollbarMode(),
      reducedMotion: this.reducedMotionQuery.matches,
      forcedColors: this.forcedColorsQuery.matches,
    };
    window.addEventListener("resize", this.handleEnvRecheck, { passive: true });
    window.addEventListener("focus", this.handleEnvRecheck);
    this.reducedMotionQuery.addEventListener("change", this.handleEnvRecheck);
    this.forcedColorsQuery.addEventListener("change", this.handleEnvRecheck);
  }

  private teardownEnvListenersIfUnused() {
    if (!this.envInitialized || this.envListeners.size > 0 || this.tasks.size > 0) return;
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.handleEnvRecheck);
      window.removeEventListener("focus", this.handleEnvRecheck);
    }
    this.reducedMotionQuery?.removeEventListener("change", this.handleEnvRecheck);
    this.forcedColorsQuery?.removeEventListener("change", this.handleEnvRecheck);
    this.reducedMotionQuery = null;
    this.forcedColorsQuery = null;
    this.envInitialized = false;
  }

  getEnvironment(): ScrollbarEnvironment {
    this.ensureEnvListeners();
    return this.env;
  }

  subscribeEnvironment(listener: EnvListener): () => void {
    this.ensureEnvListeners();
    this.envListeners.add(listener);
    listener(this.env);
    return () => {
      this.envListeners.delete(listener);
      this.teardownEnvListenersIfUnused();
    };
  }

  register(task: ScrollbarEngineTask): () => void {
    this.ensureEnvListeners();
    this.tasks.add(task);
    this.schedule(task);
    return () => {
      this.tasks.delete(task);
      this.dirtyTasks.delete(task);
      if (this.dirtyTasks.size === 0 && this.rafId !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
        this.lastTimestamp = 0;
      }
      this.teardownEnvListenersIfUnused();
    };
  }

  schedule(task: ScrollbarEngineTask) {
    if (typeof window === "undefined" || !this.tasks.has(task)) return;
    this.dirtyTasks.add(task);
    if (this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this.handleFrame);
    }
  }
}

export const scrollbarEngine = new ScrollbarEngine();

export interface ScrollAnimationState {
  active: boolean;
  startTime: number;
  durationMs: number;
  from: number;
  to: number;
}

export function createIdleScrollAnimation(): ScrollAnimationState {
  return {
    active: false,
    startTime: 0,
    durationMs: 0,
    from: 0,
    to: 0,
  };
}

export function startScrollAnimation(
  anim: ScrollAnimationState,
  from: number,
  to: number,
  durationMs: number,
  reducedMotion: boolean,
): number | null {
  if (reducedMotion || durationMs <= 0 || Math.abs(to - from) < 0.5) {
    anim.active = false;
    return to;
  }
  anim.active = true;
  anim.startTime = performance.now();
  anim.durationMs = durationMs;
  anim.from = from;
  anim.to = to;
  return null;
}

export function stepScrollAnimation(anim: ScrollAnimationState, now: number): number | null {
  if (!anim.active) return null;
  const elapsed = now - anim.startTime;
  const progress = anim.durationMs > 0 ? Math.min(1, Math.max(0, elapsed / anim.durationMs)) : 1;
  const value = anim.from + (anim.to - anim.from) * easeOutCubic(progress);
  if (progress >= 1) {
    anim.active = false;
    return anim.to;
  }
  return value;
}

export function setElementScrollInstant(el: HTMLElement, axis: ScrollAxis, value: number): void {
  if (typeof el.scrollTo === "function") {
    el.scrollTo(
      axis === "y"
        ? { top: value, behavior: "instant" }
        : { left: value, behavior: "instant" },
    );
  } else if (axis === "y") {
    el.scrollTop = value;
  } else {
    el.scrollLeft = value;
  }
}

export function setWindowScrollInstant(top: number): void {
  if (typeof window === "undefined") return;
  window.scrollTo({ top, behavior: "instant" });
}
