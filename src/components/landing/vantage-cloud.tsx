"use client";

import { useEffect, useRef } from "react";

import { useLocale } from "@/lib/i18n/context";

import { generateDesktopGpuScene } from "@/modules/landing/cloud-geometry";
import { drawCloud, readCloudPalette } from "@/modules/landing/cloud-renderer";

const HOLD_SEC = 3.0;
const TRANSITION_SEC = 1.2;
export const CLOUD_CAROUSEL_CYCLE_SEC = (HOLD_SEC + TRANSITION_SEC) * 2;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function computeCarouselSplit(elapsedSec: number): number {
  const phase =
    ((elapsedSec % CLOUD_CAROUSEL_CYCLE_SEC) + CLOUD_CAROUSEL_CYCLE_SEC) %
    CLOUD_CAROUSEL_CYCLE_SEC;
  if (phase < HOLD_SEC) return 0;
  if (phase < HOLD_SEC + TRANSITION_SEC) {
    return easeInOutCubic((phase - HOLD_SEC) / TRANSITION_SEC);
  }
  if (phase < HOLD_SEC * 2 + TRANSITION_SEC) return 1;
  return 1 - easeInOutCubic((phase - (HOLD_SEC * 2 + TRANSITION_SEC)) / TRANSITION_SEC);
}

export function VantageCloud() {
  const locale = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scene = generateDesktopGpuScene();
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let palette = readCloudPalette(canvas);
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;
    let elapsed = 0;
    let visible = true;
    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;

    const request = () => {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const tick = (now: number) => {
      frame = 0;
      if (!visible || document.hidden || !width || !height) return;
      const dt = last ? Math.min(0.06, (now - last) / 1000) : 0;
      const running = !motion.matches;
      if (running && last && dt < 1 / 32) {
        request();
        return;
      }
      last = now;
      if (running) elapsed += dt;
      const split = running ? computeCarouselSplit(elapsed) : 0;
      const step = motion.matches ? 1 : 1 - Math.exp(-dt * 11);
      x += (targetX - x) * step;
      y += (targetY - y) * step;
      drawCloud(ctx, scene, palette, {
        width,
        height,
        split,
        yaw: 0.63 + Math.sin(elapsed * 0.44) * 0.14 + x * 0.18,
        pitch: 0.31 + y * 0.11,
        scan: running ? ((elapsed % 6) / 6) * height : -50,
      });
      if (running) request();
    };
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      request();
    };
    const move = (e: PointerEvent) => {
      if (motion.matches || e.pointerType !== "mouse") return;
      targetX = (2 * e.offsetX) / width - 1;
      targetY = (2 * e.offsetY) / height - 1;
    };
    const reset = () => {
      targetX = targetY = 0;
      last = 0;
      request();
    };
    const theme = new MutationObserver(() => {
      palette = readCloudPalette(canvas);
      request();
    });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) last = 0;
      request();
    });
    const sizes = new ResizeObserver(resize);
    const onVisibility = () => {
      if (!document.hidden) last = 0;
      request();
    };
    resize();
    sizes.observe(canvas);
    observer.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", reset);
    motion.addEventListener("change", reset);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      theme.disconnect();
      observer.disconnect();
      sizes.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", reset);
      motion.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <figure className="v-cloud-stage">
      <div className="v-cloud-viewport">
        <canvas
          ref={canvasRef}
          className="v-cloud-canvas"
          role="img"
          aria-label={
            locale === "zh"
              ? "桌面主机整机与拆解轮播点云，标注处理器、内存和独立显卡"
              : "Point cloud illustration of desktop hardware highlighting CPU, memory, and discrete GPU"
          }
        />
      </div>
    </figure>
  );
}
