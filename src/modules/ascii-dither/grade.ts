import type { EffectMotionState, RenderScratch } from "./renderer";
import { clamp, luminance, maskStopOpacity } from "./types";

export function detectLightBackdrop(data: Uint8ClampedArray, sw: number, sh: number): boolean {
  if (sw < 8 || sh < 8) return false;
  const pts: [number, number][] = [
    [3, 3],
    [sw - 4, 3],
    [3, sh - 4],
    [sw - 4, sh - 4],
    [Math.floor(sw * 0.5), 3],
    [Math.floor(sw * 0.5), sh - 4],
    [3, Math.floor(sh * 0.5)],
    [sw - 4, Math.floor(sh * 0.5)],
  ];
  let sum = 0;
  for (const [x, y] of pts) {
    const o = (y * sw + x) * 4;
    sum += luminance(data[o], data[o + 1], data[o + 2]);
  }
  return sum / pts.length > 0.62;
}

export function gradeSampleForTheme(
  data: Uint8ClampedArray,
  isDark: boolean,
  isLightBackdrop: boolean,
): void {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const L = luminance(r, g, b);

    if (isDark && isLightBackdrop) {
      const targetL = 0.032 + 0.64 * Math.pow(L, 1.18);
      const gain = L > 0.005 ? targetL / L : 1;
      const luma255 = targetL * 255;
      const sat = 1.04;
      data[i] = clamp(Math.round(luma255 + (r * gain - luma255) * sat), 0, 255);
      data[i + 1] = clamp(Math.round(luma255 + (g * gain - luma255) * sat), 0, 255);
      data[i + 2] = clamp(Math.round(luma255 + (b * gain - luma255) * sat + 2), 0, 255);
    } else if (isDark) {
      const centered = L - 0.14;
      const targetL =
        centered <= 0
          ? L * 0.86
          : clamp(0.12 + 0.84 * Math.pow(centered / 0.86, 0.94), 0, 0.96);
      const gain = L > 0.005 ? targetL / L : 1;
      const luma255 = targetL * 255;
      const sat = 0.92;
      data[i] = clamp(Math.round(luma255 + (r * gain - luma255) * sat), 0, 255);
      data[i + 1] = clamp(Math.round(luma255 + (g * gain - luma255) * sat), 0, 255);
      data[i + 2] = clamp(Math.round(luma255 + (b * gain - luma255) * sat + 1.5), 0, 255);
    } else if (isLightBackdrop) {
      const targetL = clamp(L <= 0.18 ? L * 0.94 : 0.17 + 0.83 * Math.pow((L - 0.18) / 0.82, 0.9), 0, 0.975);
      const gain = L > 0.005 ? targetL / L : 1;
      data[i] = clamp(Math.round(r * gain), 0, 255);
      data[i + 1] = clamp(Math.round(g * gain), 0, 255);
      data[i + 2] = clamp(Math.round(b * gain), 0, 255);
    } else {
      const targetL =
        L <= 0.12 ? L * 0.96 : clamp(0.115 + 0.885 * Math.pow((L - 0.12) / 0.88, 0.92), 0, 1);
      const gain = L > 0.005 ? targetL / L : 1;
      data[i] = clamp(Math.round(r * gain), 0, 255);
      data[i + 1] = clamp(Math.round(g * gain), 0, 255);
      data[i + 2] = clamp(Math.round(b * gain), 0, 255);
    }
    data[i + 3] = 255;
  }
}

export function drawMaskGradient(
  ctx: CanvasRenderingContext2D,
  scratch: RenderScratch,
  boxW: number,
  boxH: number,
  maskValue: number,
  isDark: boolean,
  motion?: EffectMotionState,
  isLightBackdrop = false,
): void {
  const bases = isDark ? [44, 20, 50] : [54, 20, 38];
  const ch = isDark ? "18, 18, 20" : "245, 244, 246";
  const a0 = maskStopOpacity(maskValue, bases[0]);
  const a1 = maskStopOpacity(maskValue, bases[1]);
  const a2 = maskStopOpacity(maskValue, bases[2]);

  const paintVeil = (target: CanvasRenderingContext2D, w: number, h: number) => {
    const grad = target.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, `rgba(${ch}, ${a0.toFixed(4)})`);
    grad.addColorStop(0.42, `rgba(${ch}, ${a1.toFixed(4)})`);
    grad.addColorStop(1, `rgba(${ch}, ${a2.toFixed(4)})`);
    target.fillStyle = grad;
    target.fillRect(0, 0, w, h);

    if (isDark && maskValue > 0) {
      if (isLightBackdrop) {
        const edgeAlpha = clamp(0.78 + (maskValue / 100) * 0.2, 0.68, 0.96);
        target.save();
        target.translate(w * 0.5, h * 0.52);
        target.scale(1.16, 0.92);
        const radius = Math.min(w, h) * 0.68;
        const spot = target.createRadialGradient(0, 0, radius * 0.38, 0, 0, radius * 1.02);
        spot.addColorStop(0, "rgba(18, 18, 20, 0)");
        spot.addColorStop(0.56, `rgba(18, 18, 20, ${(edgeAlpha * 0.34).toFixed(3)})`);
        spot.addColorStop(1, `rgba(18, 18, 20, ${edgeAlpha.toFixed(3)})`);
        target.fillStyle = spot;
        target.fillRect(-w, -h, w * 2, h * 2);
        target.restore();
      } else {
        const vigStrength = clamp((maskValue / 100) * 0.44, 0.08, 0.36);
        const vig = target.createRadialGradient(
          w * 0.5,
          h * 0.48,
          Math.min(w, h) * 0.3,
          w * 0.5,
          h * 0.5,
          Math.max(w, h) * 0.72,
        );
        vig.addColorStop(0, "rgba(18, 18, 20, 0)");
        vig.addColorStop(1, `rgba(18, 18, 20, ${vigStrength.toFixed(3)})`);
        target.fillStyle = vig;
        target.fillRect(0, 0, w, h);
      }
    }
  };

  if (!motion || !motion.active || motion.hover <= 0.01) {
    paintVeil(ctx, boxW, boxH);
    return;
  }

  const mw = Math.max(1, Math.round(boxW * 0.5));
  const mh = Math.max(1, Math.round(boxH * 0.5));
  if (scratch.maskCanvas.width !== mw || scratch.maskCanvas.height !== mh) {
    scratch.maskCanvas.width = mw;
    scratch.maskCanvas.height = mh;
  }
  const mctx = scratch.maskCtx;
  mctx.globalCompositeOperation = "source-over";
  mctx.clearRect(0, 0, mw, mh);

  paintVeil(mctx, mw, mh);

  const lx = motion.pointerX * mw;
  const ly = motion.pointerY * mh;
  const rad = Math.min(mw, mh) * 0.38;
  const punch = mctx.createRadialGradient(lx, ly, 0, lx, ly, rad);
  punch.addColorStop(0, `rgba(0, 0, 0, ${(0.62 * motion.hover).toFixed(3)})`);
  punch.addColorStop(0.65, `rgba(0, 0, 0, ${(0.24 * motion.hover).toFixed(3)})`);
  punch.addColorStop(1, "rgba(0, 0, 0, 0)");

  mctx.globalCompositeOperation = "destination-out";
  mctx.fillStyle = punch;
  mctx.fillRect(0, 0, mw, mh);
  mctx.globalCompositeOperation = "source-over";

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(scratch.maskCanvas, 0, 0, mw, mh, 0, 0, boxW, boxH);
}
