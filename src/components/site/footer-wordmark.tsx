"use client";

import { useEffect, useRef } from "react";

import {
  ACCENT_BUCKETS,
  buildStippleField,
  buildWordmarkStyles,
  INK_BUCKETS,
  type ParticleField,
  readWordmarkPalette,
} from "@/components/site/footer-wordmark-field";
import { SITE } from "@/lib/site";

export function FooterWordmark() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef({ active: false, x: -999, y: -999 });

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let disposed = false;
    let palette = readWordmarkPalette(wrap);
    let styles = buildWordmarkStyles(palette);
    let width = 0;
    let height = 0;
    let dpr = 1;
    let field: ParticleField | null = null;
    let visible = false;
    let entered = false;
    let enterStart = 0;
    let rafId = 0;
    let lastNow = performance.now();
    let lastPaint = 0;
    let scanElapsed = 2.4;
    let driftClock = 0;

    const inkBuckets: number[][] = Array.from({ length: INK_BUCKETS }, () => []);
    const accentBuckets: number[][] = Array.from({ length: ACCENT_BUCKETS }, () => []);

    const mqReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mqReduced.matches;

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const drawFrame = (now: number, forceStatic = false) => {
      if (disposed || !field || field.count === 0) return;

      const dt = forceStatic ? 0 : Math.min(0.04, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (!reduced && !forceStatic) {
        scanElapsed = (scanElapsed + dt) % 8.4;
        driftClock += dt;
      }

      const enterT = reduced || forceStatic ? 1 : entered ? Math.min(1, (now - enterStart) / 1080) : 0;

      const rawPhase = reduced ? -1 : scanElapsed / 8.4;
      const easedPhase =
        rawPhase < 0
          ? -1
          : rawPhase < 0.5
            ? 2 * rawPhase * rawPhase
            : 1 - Math.pow(-2 * rawPhase + 2, 2) / 2;
      const scanU = rawPhase < 0 ? -1 : -0.14 + easedPhase * 1.28;

      const ptr = pointerRef.current;
      const repulseR = width < 640 ? 64 : 104;
      const repulseRSq = repulseR * repulseR;
      const springK = 14;
      const damp = Math.pow(0.8, dt * 60);

      let anyMotion = enterT < 1 || (!reduced && ptr.active);

      for (let b = 0; b < INK_BUCKETS; b++) inkBuckets[b].length = 0;
      for (let b = 0; b < ACCENT_BUCKETS; b++) accentBuckets[b].length = 0;

      const { count, hx, hy, x, y, vx, vy, tone, size, xNorm, yNorm, seed } = field;

      for (let i = 0; i < count; i++) {
        const delay = xNorm[i] * 0.34 + seed[i] * 0.08;
        const localEnter =
          enterT >= 1 ? 1 : Math.min(1, Math.max(0, (enterT - delay) / Math.max(0.2, 1 - delay)));
        const easeEnter = 1 - Math.pow(1 - localEnter, 3);
        if (easeEnter <= 0.01) continue;

        let px = x[i];
        let py = y[i];
        let pvx = vx[i];
        let pvy = vy[i];
        let hoverTint = 0;

        if (!reduced && !forceStatic) {
          if (ptr.active) {
            const dx = px - ptr.x;
            const dy = py - ptr.y;
            const dSq = dx * dx + dy * dy;
            if (dSq < repulseRSq && dSq > 0.25) {
              const dist = Math.sqrt(dSq);
              const force = (1 - dist / repulseR) * 46;
              pvx += (dx / dist) * force * dt * 16;
              pvy += ((dy / dist) * force - 5) * dt * 16;
              hoverTint = 1 - dist / repulseR;
            }
          }

          pvx += (hx[i] - px) * springK * dt;
          pvy += (hy[i] - py) * springK * dt;
          pvx *= damp;
          pvy *= damp;
          px += pvx * dt * 18;
          py += pvy * dt * 18;

          if (Math.abs(px - hx[i]) + Math.abs(py - hy[i]) > 0.14) {
            anyMotion = true;
          }
          x[i] = px;
          y[i] = py;
          vx[i] = pvx;
          vy[i] = pvy;
        }

        const mistFactor = !reduced && !forceStatic && yNorm[i] > 0.65 ? (yNorm[i] - 0.65) / 0.35 : 0;
        const mistX =
          mistFactor > 0 ? Math.sin(driftClock * 1.15 + seed[i] * 6.283) * 1.2 * mistFactor : 0;
        const mistY =
          mistFactor > 0 ? Math.cos(driftClock * 0.9 + seed[i] * 6.283) * 0.9 * mistFactor : 0;

        const riseOffset = (1 - easeEnter) * 15;
        const dScan = Math.abs(xNorm[i] - scanU);
        const scanLift = scanU >= -0.1 && dScan < 0.085 ? Math.pow(1 - dScan / 0.085, 2) : 0;
        const accentMix = Math.min(1, scanLift * 0.85 + hoverTint * 0.95);

        const drawX = px + mistX;
        const drawY = py + riseOffset + mistY;
        const sz = size[i] + scanLift * 0.35 + hoverTint * 0.35;

        if (accentMix > 0.12) {
          const ab = Math.min(ACCENT_BUCKETS - 1, Math.floor(accentMix * ACCENT_BUCKETS));
          accentBuckets[ab].push(drawX - sz * 0.5, drawY - sz * 0.5, sz);
        } else {
          const effTone = tone[i] * easeEnter;
          const ib = Math.min(INK_BUCKETS - 1, Math.max(0, Math.floor(effTone * INK_BUCKETS)));
          inkBuckets[ib].push(drawX - sz * 0.5, drawY - sz * 0.5, sz);
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      for (let b = 0; b < INK_BUCKETS; b++) {
        const pts = inkBuckets[b];
        if (pts.length === 0) continue;
        ctx.fillStyle = styles.inkStyles[b];
        ctx.beginPath();
        for (let k = 0; k < pts.length; k += 3) {
          ctx.rect(pts[k], pts[k + 1], pts[k + 2], pts[k + 2]);
        }
        ctx.fill();
      }

      for (let b = 0; b < ACCENT_BUCKETS; b++) {
        const pts = accentBuckets[b];
        if (pts.length === 0) continue;
        ctx.fillStyle = styles.accentStyles[b];
        ctx.beginPath();
        for (let k = 0; k < pts.length; k += 3) {
          ctx.rect(pts[k], pts[k + 1], pts[k + 2], pts[k + 2]);
        }
        ctx.fill();
      }

      if (!reduced && !forceStatic && visible && !document.hidden && !disposed) {
        const cadence = anyMotion ? 16 : 33;
        lastPaint = now;
        const schedule = (nextNow: number) => {
          rafId = 0;
          if (disposed || !visible || document.hidden || reduced) return;
          if (nextNow - lastPaint >= cadence) {
            drawFrame(nextNow);
          } else {
            rafId = window.requestAnimationFrame(schedule);
          }
        };
        rafId = window.requestAnimationFrame(schedule);
      }
    };

    const rebuild = () => {
      if (disposed) return;
      const rect = wrap.getBoundingClientRect();
      const nextW = Math.max(1, Math.floor(rect.width));
      const nextH = Math.max(1, Math.floor(rect.height));
      if (nextW === width && nextH === height && field && field.count > 0) {
        return;
      }
      width = nextW;
      height = nextH;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      palette = readWordmarkPalette(wrap);
      styles = buildWordmarkStyles(palette);
      field = buildStippleField(width, height, SITE.name, palette.fontFamily);
      drawFrame(performance.now(), true);
    };

    const startLoop = () => {
      if (disposed || reduced || !visible || document.hidden || rafId) return;
      lastNow = performance.now();
      rafId = window.requestAnimationFrame((t) => {
        rafId = 0;
        drawFrame(t);
      });
    };

    const onReduced = (e: MediaQueryListEvent) => {
      if (disposed) return;
      reduced = e.matches;
      if (reduced) {
        stopLoop();
        drawFrame(performance.now(), true);
      } else {
        startLoop();
      }
    };
    mqReduced.addEventListener("change", onReduced);

    const mo = new MutationObserver(() => {
      if (disposed) return;
      palette = readWordmarkPalette(wrap);
      styles = buildWordmarkStyles(palette);
      drawFrame(performance.now(), reduced);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const ro = new ResizeObserver(rebuild);
    ro.observe(wrap);

    const io = new IntersectionObserver(
      ([entry]) => {
        if (disposed) return;
        visible = entry.isIntersecting;
        if (visible) {
          if (!entered) {
            entered = true;
            enterStart = performance.now();
          }
          if (!reduced) startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.05 },
    );
    io.observe(wrap);

    const onVis = () => {
      if (disposed) return;
      if (document.hidden) stopLoop();
      else startLoop();
    };
    document.addEventListener("visibilitychange", onVis);

    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (disposed) return;
        width = 0;
        rebuild();
      });
    } else {
      rebuild();
    }

    return () => {
      disposed = true;
      stopLoop();
      mqReduced.removeEventListener("change", onReduced);
      document.removeEventListener("visibilitychange", onVis);
      mo.disconnect();
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      className="v-footer__wordmark"
      onPointerEnter={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = { active: true, x: e.clientX - rect.left, y: e.clientY - rect.top };
      }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = { active: true, x: e.clientX - rect.left, y: e.clientY - rect.top };
      }}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
    >
      <canvas
        ref={canvasRef}
        className="v-footer__wordmark-canvas"
        role="img"
        aria-label={SITE.name}
      />
    </div>
  );
}
