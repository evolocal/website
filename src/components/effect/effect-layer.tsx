"use client";

import { useEffect, useRef, type ReactNode } from "react";

import {
  createRenderScratch,
  renderEffectToCanvas,
  type EffectMotionState,
  type RenderScratch,
} from "@/modules/ascii-dither/renderer";
import type { EffectSettings, FilterMode, PaletteId } from "@/modules/ascii-dither/types";

import "./effect-layer.css";

interface EffectLayerFrameProps {
  objectPosition?: string;
  className?: string;
  overlay?: ReactNode;
}

export interface EffectLayerProps extends EffectLayerFrameProps {
  settings: EffectSettings;
  animate?: boolean;
  phaseOffset?: number;
  children: ReactNode;
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export function EffectLayer({
  settings,
  objectPosition = "50% 50%",
  className = "",
  animate = true,
  phaseOffset = 0,
  overlay,
  children,
}: EffectLayerProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scratchRef = useRef<RenderScratch | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const settingsRef = useRef<EffectSettings>(settings);
  const objectPosRef = useRef<string>(objectPosition);
  const animateRef = useRef<boolean>(animate);
  const phaseOffsetRef = useRef<number>(phaseOffset);

  const lastFilterRef = useRef<FilterMode>(settings.filter);
  const lastPaletteRef = useRef<PaletteId>(settings.palette);
  const hasRenderedRef = useRef<boolean>(false);
  const fadeStateRef = useRef<{ active: boolean; start: number }>({ active: false, start: 0 });
  const debounceTimerRef = useRef<number | null>(null);
  const lastImageDrawRef = useRef<number>(0);
  const isDarkRef = useRef<boolean>(false);
  const isVisibleRef = useRef<boolean>(false);
  const reducedMotionRef = useRef<boolean>(false);
  const redrawRef = useRef<((allowFade: boolean) => void) | null>(null);

  const motionRef = useRef({
    time: phaseOffset,
    entranceStarted: false,
    entranceStart: 0,
    entrance: 0,
    targetHover: 0,
    hover: 0,
    tx: 0.5,
    ty: 0.5,
    cx: 0.5,
    cy: 0.5,
  });

  useEffect(() => {
    const prevFilter = lastFilterRef.current;
    const prevPalette = lastPaletteRef.current;
    const shouldFade =
      hasRenderedRef.current &&
      (prevFilter !== settings.filter || prevPalette !== settings.palette);

    settingsRef.current = settings;
    objectPosRef.current = objectPosition;
    animateRef.current = animate;
    phaseOffsetRef.current = phaseOffset;
    lastFilterRef.current = settings.filter;
    lastPaletteRef.current = settings.palette;

    const wrap = wrapRef.current;
    const source = wrap?.querySelector<HTMLImageElement | HTMLVideoElement>("img, video");
    if (!source || source instanceof HTMLVideoElement) return;

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const now = performance.now();
    const sinceLast = now - lastImageDrawRef.current;
    if (shouldFade || sinceLast >= 72) {
      lastImageDrawRef.current = now;
      redrawRef.current?.(shouldFade);
    } else {
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        lastImageDrawRef.current = performance.now();
        redrawRef.current?.(shouldFade);
      }, 72);
    }
  }, [settings, objectPosition, animate, phaseOffset]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const display = canvasRef.current;
    if (!wrap || !display) return;

    const source = wrap.querySelector<HTMLImageElement | HTMLVideoElement>("img, video");
    if (!source) return;

    if (!scratchRef.current) scratchRef.current = createRenderScratch();
    if (!workCanvasRef.current) workCanvasRef.current = document.createElement("canvas");
    if (!prevCanvasRef.current) prevCanvasRef.current = document.createElement("canvas");

    const scratch = scratchRef.current;
    const workCanvas = workCanvasRef.current;
    const prevCanvas = prevCanvasRef.current;
    if (!scratch) return;

    const readTheme = () => {
      isDarkRef.current = document.documentElement.classList.contains("dark");
    };
    readTheme();

    const mqReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = mqReduced.matches;
    const onReducedChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      drawNow(false);
    };
    mqReduced.addEventListener("change", onReducedChange);

    const buildMotionState = (): EffectMotionState => {
      const active = animateRef.current && !reducedMotionRef.current;
      const m = motionRef.current;
      return {
        time: m.time,
        entrance: active ? m.entrance : 1,
        pointerX: m.cx,
        pointerY: m.cy,
        hover: active ? m.hover : 0,
        active,
      };
    };

    const drawNow = (allowFade: boolean) => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;

      const hadFrame = hasRenderedRef.current && display.width > 0 && display.height > 0;
      if (allowFade && hadFrame && !reducedMotionRef.current) {
        prevCanvas.width = display.width;
        prevCanvas.height = display.height;
        const pCtx = prevCanvas.getContext("2d");
        pCtx?.clearRect(0, 0, prevCanvas.width, prevCanvas.height);
        pCtx?.drawImage(display, 0, 0);
        fadeStateRef.current = { active: true, start: performance.now() };
      }

      const ok = renderEffectToCanvas(
        workCanvas,
        scratch,
        source,
        rect.width,
        rect.height,
        settingsRef.current,
        isDarkRef.current,
        objectPosRef.current,
        buildMotionState(),
        getComputedStyle(wrap).backgroundColor,
      );
      if (!ok) return;

      if (display.width !== workCanvas.width || display.height !== workCanvas.height) {
        display.width = workCanvas.width;
        display.height = workCanvas.height;
      }

      const dCtx = display.getContext("2d");
      if (!dCtx) return;

      hasRenderedRef.current = true;
      dCtx.clearRect(0, 0, display.width, display.height);

      if (fadeStateRef.current.active && hadFrame) {
        const p = Math.min(1, (performance.now() - fadeStateRef.current.start) / 150);
        dCtx.globalAlpha = 1;
        dCtx.drawImage(prevCanvas, 0, 0, display.width, display.height);
        dCtx.globalAlpha = p;
        dCtx.drawImage(workCanvas, 0, 0, display.width, display.height);
        dCtx.globalAlpha = 1;
        if (p >= 1) {
          fadeStateRef.current.active = false;
        } else if (animRaf === 0 && isVisibleRef.current && !document.hidden) {
          lastTick = performance.now();
          animRaf = window.requestAnimationFrame(tick);
        }
      } else {
        dCtx.globalAlpha = 1;
        dCtx.drawImage(workCanvas, 0, 0);
      }
    };

    redrawRef.current = drawNow;

    const mo = new MutationObserver(() => {
      const prev = isDarkRef.current;
      readTheme();
      if (prev !== isDarkRef.current) drawNow(false);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const ro = new ResizeObserver(() => {
      drawNow(false);
    });
    ro.observe(wrap);

    let animRaf = 0;
    let lastTick = performance.now();
    let lastPaint = 0;

    const stopAnimLoop = () => {
      if (animRaf) {
        window.cancelAnimationFrame(animRaf);
        animRaf = 0;
      }
    };

    const tick = (now: number) => {
      animRaf = 0;
      if (document.hidden || !isVisibleRef.current) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
      lastTick = now;

      const m = motionRef.current;
      const shouldAnimate = animateRef.current && !reducedMotionRef.current;

      if (shouldAnimate) {
        m.time += dt;
        if (!m.entranceStarted) {
          m.entranceStarted = true;
          m.entranceStart = now;
        }
        m.entrance = easeOutExpo(Math.min(1, (now - m.entranceStart) / 760));
        m.hover += (m.targetHover - m.hover) * Math.min(1, dt * 10);
        if (Math.abs(m.targetHover - m.hover) < 0.002) m.hover = m.targetHover;
        m.cx += (m.tx - m.cx) * Math.min(1, dt * 14);
        m.cy += (m.ty - m.cy) * Math.min(1, dt * 14);
      }

      const highCadence =
        fadeStateRef.current.active ||
        m.entrance < 0.995 ||
        m.hover > 0.01 ||
        m.targetHover > 0;
      const minInterval = highCadence ? 16 : 34;

      if (now - lastPaint >= minInterval) {
        lastPaint = now;
        drawNow(false);
      }

      if (shouldAnimate || fadeStateRef.current.active) {
        animRaf = window.requestAnimationFrame(tick);
      }
    };

    const startAnimLoop = () => {
      if (source instanceof HTMLVideoElement) return;
      if (animRaf === 0 && isVisibleRef.current && !document.hidden) {
        lastTick = performance.now();
        animRaf = window.requestAnimationFrame(tick);
      }
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        isVisibleRef.current = entry.isIntersecting;
        if (entry.isIntersecting) {
          if (animateRef.current && !reducedMotionRef.current) {
            startAnimLoop();
          } else {
            drawNow(false);
          }
        } else {
          stopAnimLoop();
        }
      },
      { threshold: 0.05 },
    );
    io.observe(wrap);

    const onVisibilityChange = () => {
      if (document.hidden) stopAnimLoop();
      else if (isVisibleRef.current && animateRef.current && !reducedMotionRef.current) {
        startAnimLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (source instanceof HTMLVideoElement) {
      const vid = source;
      const hasRvfc = typeof vid.requestVideoFrameCallback === "function";
      let vfcId = 0;
      let rafId = 0;
      let stopped = false;

      const scheduleNext = () => {
        if (stopped || vid.paused || vid.ended) return;
        if (hasRvfc) {
          vfcId = vid.requestVideoFrameCallback(() => {
            if (isVisibleRef.current) drawNow(false);
            scheduleNext();
          });
        } else {
          rafId = window.requestAnimationFrame(() => {
            if (isVisibleRef.current) drawNow(false);
            scheduleNext();
          });
        }
      };

      const onPlay = () => scheduleNext();
      const onFrameReady = () => drawNow(false);
      vid.addEventListener("play", onPlay);
      vid.addEventListener("loadeddata", onFrameReady);
      vid.addEventListener("seeked", onFrameReady);
      if (vid.readyState >= 2) drawNow(false);
      if (!vid.paused) scheduleNext();

      return () => {
        stopped = true;
        vid.removeEventListener("play", onPlay);
        vid.removeEventListener("loadeddata", onFrameReady);
        vid.removeEventListener("seeked", onFrameReady);
        if (vfcId && typeof vid.cancelVideoFrameCallback === "function") {
          vid.cancelVideoFrameCallback(vfcId);
        }
        if (rafId) window.cancelAnimationFrame(rafId);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        mqReduced.removeEventListener("change", onReducedChange);
        mo.disconnect();
        ro.disconnect();
        io.disconnect();
        redrawRef.current = null;
      };
    }

    const img = source;
    const onLoad = () => {
      scratch.cache = null;
      lastImageDrawRef.current = performance.now();
      drawNow(false);
      if (isVisibleRef.current && animateRef.current && !reducedMotionRef.current) {
        startAnimLoop();
      }
    };
    img.addEventListener("load", onLoad);
    if (img.complete && img.naturalWidth > 0) {
      onLoad();
    }

    return () => {
      stopAnimLoop();
      img.removeEventListener("load", onLoad);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      mqReduced.removeEventListener("change", onReducedChange);
      mo.disconnect();
      ro.disconnect();
      io.disconnect();
      redrawRef.current = null;
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      className={`ef-layer ${className}`.trim()}
      onPointerEnter={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          motionRef.current.tx = (e.clientX - rect.left) / rect.width;
          motionRef.current.ty = (e.clientY - rect.top) / rect.height;
          motionRef.current.cx = motionRef.current.tx;
          motionRef.current.cy = motionRef.current.ty;
        }
        motionRef.current.targetHover = 1;
      }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          motionRef.current.tx = (e.clientX - rect.left) / rect.width;
          motionRef.current.ty = (e.clientY - rect.top) / rect.height;
        }
        motionRef.current.targetHover = 1;
      }}
      onPointerLeave={() => {
        motionRef.current.targetHover = 0;
      }}
    >
      {children}
      <canvas ref={canvasRef} className="ef-layer__canvas" aria-hidden="true" />
      {overlay && <div className="ef-layer__overlay">{overlay}</div>}
    </div>
  );
}
