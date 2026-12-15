"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";

export interface QualityStageItem {
  index: string;
  name: string;
  gateLabel: string;
  desc: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  lane: number;
  keep: boolean;
  size: number;
  seed: number;
}

const GATE_XS = [0.28, 0.56, 0.82] as const;
const LANE_YS = [0.24, 0.41, 0.59, 0.76] as const;
const PARTICLE_COUNT = 128;

function readThemeColors(el: HTMLElement) {
  const s = getComputedStyle(el);
  return {
    ink: s.getPropertyValue("--ink").trim() || "#16181a",
    ink3: s.getPropertyValue("--ink-3").trim() || "#6a6c6e",
    seal: s.getPropertyValue("--seal").trim() || "#5053a8",
    rule: s.getPropertyValue("--rule-strong").trim() || "#c9c7c4",
  };
}

function createParticles(): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const keep = i % 3 !== 0;
    const lane = i % LANE_YS.length;
    const seed = ((i * 73 + 17) % 97) / 97;
    list.push({
      x: i / PARTICLE_COUNT + seed * 0.04,
      y: 0.12 + ((i * 41) % 76) / 100,
      vx: 0.042 + seed * 0.028,
      vy: (seed - 0.5) * 0.025,
      lane,
      keep,
      size: keep ? 1.85 + (i % 2) * 0.45 : 1.35,
      seed,
    });
  }
  return list;
}

function gateXAt(cursor: number): number {
  const clamped = Math.max(0, Math.min(GATE_XS.length - 1, cursor));
  const lo = Math.floor(clamped);
  const hi = Math.min(GATE_XS.length - 1, lo + 1);
  const t = clamped - lo;
  return GATE_XS[lo]! + (GATE_XS[hi]! - GATE_XS[lo]!) * t;
}

export function QualitySignalShowcase({
  stages,
  locale: explicitLocale,
}: {
  stages: readonly QualityStageItem[];
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const [activeGate, setActiveGate] = useState<number>(1);
  const [indicator, setIndicator] = useState({ y: 0, scaleY: 0, ready: false });
  const activeGateRef = useRef<number>(1);
  const listRef = useRef<HTMLOListElement>(null);
  const itemRefs = useRef<Array<HTMLLIElement | null>>([]);
  const stageBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const footBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef({ active: false, x: -999, y: -999 });

  const syncIndicator = useCallback((index: number) => {
    const list = listRef.current;
    const item = itemRefs.current[index];
    if (!list || !item || list.offsetHeight === 0) return;
    setIndicator({
      y: item.offsetTop,
      scaleY: item.offsetHeight / list.offsetHeight,
      ready: true,
    });
  }, []);

  useEffect(() => {
    activeGateRef.current = activeGate;
    const frameId = window.requestAnimationFrame(() => syncIndicator(activeGate));
    return () => window.cancelAnimationFrame(frameId);
  }, [activeGate, syncIndicator]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const ro = new ResizeObserver(() => syncIndicator(activeGateRef.current));
    ro.observe(list);
    return () => ro.disconnect();
  }, [syncIndicator]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let disposed = false;
    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let visible = false;
    let lastTime = performance.now();
    let gateCursor = activeGateRef.current;
    let colors = readThemeColors(wrap);
    const particles = createParticles();

    const mqReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mqReduced.matches;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      colors = readThemeColors(wrap);
    };

    const draw = (now: number, stepMotion: boolean) => {
      if (disposed || width <= 1 || height <= 1) return;
      const dt = stepMotion ? Math.min(0.04, Math.max(0.004, (now - lastTime) / 1000)) : 0;
      lastTime = now;

      // Interruptible smooth glide of active vertical gate cursor (motion-11, motion-17)
      const targetGate = activeGateRef.current;
      if (!stepMotion || reduced) {
        gateCursor = targetGate;
      } else {
        gateCursor += (targetGate - gateCursor) * Math.min(1, 11 * dt);
        if (Math.abs(targetGate - gateCursor) < 0.002) gateCursor = targetGate;
      }

      ctx.clearRect(0, 0, width, height);

      const ptr = pointerRef.current;

      // Ambient horizontal guide tracks brighten gently near hovered lane (design-4)
      ctx.lineWidth = 1;
      for (const ly of LANE_YS) {
        const py = Math.round(ly * height) + 0.5;
        const nearPtr = ptr.active && Math.abs(ptr.y - py) < 28;
        ctx.strokeStyle = nearPtr ? colors.seal : colors.rule;
        ctx.globalAlpha = nearPtr ? 0.58 : 0.24;
        ctx.beginPath();
        ctx.moveTo(Math.round(GATE_XS[1] * width), py);
        ctx.lineTo(width - 16, py);
        ctx.stroke();
      }

      // Base dashed vertical gates
      GATE_XS.forEach((gx, idx) => {
        const px = Math.round(gx * width) + 0.5;
        const proximity = Math.max(0, 1 - Math.abs(gateCursor - idx));
        ctx.strokeStyle = colors.rule;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(px, 28);
        ctx.lineTo(px, height - 28);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = proximity > 0.5 ? colors.seal : colors.ink3;
        ctx.globalAlpha = 0.65 + proximity * 0.35;
        ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(`0${idx + 1}`, px + 8, 40);
      });

      // Continuous gliding active gate highlight line (motion-17)
      const activeXRatio = gateXAt(gateCursor);
      const activePx = Math.round(activeXRatio * width) + 0.5;
      ctx.strokeStyle = colors.seal;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(activePx, 28);
      ctx.lineTo(activePx, height - 28);
      ctx.stroke();

      for (const p of particles) {
        if (stepMotion) {
          p.x += p.vx * dt;
          if (p.x > 1.04) {
            p.x = -0.04;
            p.y = 0.14 + ((p.seed * 72 + now * 0.00013) % 72) / 100;
          }
          const targetY = LANE_YS[p.lane]!;
          if (p.keep && p.x > GATE_XS[0]) {
            const pull = p.x > GATE_XS[1] ? 4.8 : 2.1;
            p.y += (targetY - p.y) * Math.min(1, pull * dt);
          } else {
            p.y += p.vy * dt;
            if (p.y < 0.12 || p.y > 0.88) p.vy *= -1;
          }
        }

        let alpha = 0.58;
        if (!p.keep && p.x > GATE_XS[0]) {
          const fade = Math.max(0, 1 - (p.x - GATE_XS[0]) / 0.24);
          alpha = 0.52 * fade;
        } else if (p.keep && p.x > GATE_XS[1]) {
          alpha = 0.92;
        }
        if (alpha <= 0.02) continue;

        let px = p.x * width;
        let py = p.y * height;

        if (ptr.active) {
          const dx = px - ptr.x;
          const dy = py - ptr.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 84 && dist > 0.5) {
            const push = ((84 - dist) / 84) * 9;
            px += (dx / dist) * push;
            py += (dy / dist) * push;
          }
        }

        const verified = p.keep && p.x >= GATE_XS[1];
        const nearFocused = Math.abs(p.x - activeXRatio) < 0.065;

        ctx.fillStyle = verified || nearFocused ? colors.seal : colors.ink;
        ctx.globalAlpha = nearFocused ? Math.min(1, alpha + 0.25) : alpha;
        ctx.fillRect(Math.round(px), Math.round(py), p.size * 2, p.size * 2);
      }

      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      if (disposed || !visible || reduced) {
        rafId = 0;
        return;
      }
      draw(now, true);
      rafId = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (reduced) {
        draw(performance.now(), false);
        return;
      }
      if (!rafId && visible) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    resize();
    draw(performance.now(), false);

    const ro = new ResizeObserver(() => {
      resize();
      if (reduced) draw(performance.now(), false);
    });
    ro.observe(wrap);

    const io = new IntersectionObserver(
      (entries) => {
        visible = Boolean(entries[0]?.isIntersecting);
        if (visible) start();
        else if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0.05 },
    );
    io.observe(wrap);

    const themeObs = new MutationObserver(() => {
      colors = readThemeColors(wrap);
      if (reduced) draw(performance.now(), false);
    });
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const onReducedChange = () => {
      reduced = mqReduced.matches;
      if (reduced && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        draw(performance.now(), false);
      } else {
        start();
      }
    };
    mqReduced.addEventListener("change", onReducedChange);

    const onMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      pointerRef.current = { active: true, x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const onLeave = () => {
      pointerRef.current.active = false;
    };
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      themeObs.disconnect();
      mqReduced.removeEventListener("change", onReducedChange);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  const handleStageKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    group: "stage" | "foot",
  ) => {
    const prevKey = group === "stage" ? "ArrowUp" : "ArrowLeft";
    const nextKey = group === "stage" ? "ArrowDown" : "ArrowRight";
    let next = index;
    if (event.key === prevKey) next = (index - 1 + stages.length) % stages.length;
    else if (event.key === nextKey) next = (index + 1) % stages.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = stages.length - 1;
    else return;

    event.preventDefault();
    setActiveGate(next);
    const refs = group === "stage" ? stageBtnRefs.current : footBtnRefs.current;
    refs[next]?.focus();
  };

  return (
    <div className="ab-quality-grid">
      <div className="ab-quality-copy">
        <h2 id="ab-quality-heading" className="ab-chapter__title">
          {locale === "zh" ? "质量是怎么保证的" : "How quality is maintained"}
        </h2>
        <p className="ab-quality-lead">
          {locale === "zh"
            ? "内容按固定路径上线：先定来源，再核实归类，最后连同原始出处一并呈现。"
            : "Every entry follows a fixed path: vetted source first, checked and categorized next, then published alongside primary links."}
        </p>

        <ol ref={listRef} className="ab-stages" data-indicator-ready={indicator.ready ? "true" : "false"}>
          <span
            aria-hidden="true"
            className="ab-stages__indicator"
            style={{
              transform: `translate3d(0, ${indicator.y}px, 0) scaleY(${indicator.scaleY})`,
            }}
          />
          {stages.map((stage, idx) => {
            const active = activeGate === idx;
            return (
              <li
                key={stage.index}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                className="ab-stage"
                data-active={active ? "true" : "false"}
              >
                <button
                  ref={(el) => {
                    stageBtnRefs.current[idx] = el;
                  }}
                  type="button"
                  className="ab-stage__trigger"
                  aria-pressed={active}
                  onMouseEnter={() => setActiveGate(idx)}
                  onFocus={() => setActiveGate(idx)}
                  onClick={() => setActiveGate(idx)}
                  onKeyDown={(event) => handleStageKeyDown(event, idx, "stage")}
                >
                  <div className="ab-stage__head">
                    <span className="ab-stage__num">{stage.index}</span>
                    <span className="ab-stage__name">{stage.name}</span>
                  </div>
                  <p className="ab-stage__desc">{stage.desc}</p>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="ab-signal-plate">
        <div className="ab-signal-plate__canvas-wrap" ref={wrapRef}>
          <canvas ref={canvasRef} className="ab-signal-plate__canvas" aria-hidden="true" />
        </div>
        <div
          className="ab-signal-plate__foot"
          role="group"
          aria-label={locale === "zh" ? "内容筛选阶段" : "Content filtering stages"}
          style={{ "--active-gate": activeGate } as CSSProperties}
        >
          <span aria-hidden="true" className="ab-signal-plate__slider" />
          {stages.map((stage, idx) => {
            const active = activeGate === idx;
            return (
              <button
                key={stage.index}
                ref={(el) => {
                  footBtnRefs.current[idx] = el;
                }}
                type="button"
                className="ab-signal-plate__tag"
                aria-pressed={active}
                data-active={active ? "true" : "false"}
                onClick={() => setActiveGate(idx)}
                onKeyDown={(event) => handleStageKeyDown(event, idx, "foot")}
              >
                {stage.index} {stage.gateLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
