import { renderDitherFrame } from "./dither";
import { detectLightBackdrop, drawMaskGradient, gradeSampleForTheme } from "./grade";
import {
  buildPaletteLut,
  clamp,
  hsvToRgb,
  luminance,
  range,
  rgbToHsv,
  type EffectSettings,
  type PaletteId,
} from "./types";

const ASCII_CHARS = "  .,:;-=+xX08S#&@";
const ASCII_FONT_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';

export interface EffectMotionState {
  time: number;
  entrance: number;
  pointerX: number;
  pointerY: number;
  hover: number;
  active: boolean;
}

interface SampleCacheEntry {
  srcKey: string;
  sw: number;
  sh: number;
  palette: PaletteId;
  objectPosition: string;
  isDark: boolean;
  backgroundColor: string;
  isLightBackdrop: boolean;
  data: Uint8ClampedArray;
  low: number;
  high: number;
}

export interface RenderScratch {
  sampleCanvas: HTMLCanvasElement;
  sampleCtx: CanvasRenderingContext2D;
  ditherCanvas: HTMLCanvasElement;
  ditherCtx: CanvasRenderingContext2D;
  maskCanvas: HTMLCanvasElement;
  maskCtx: CanvasRenderingContext2D;
  cache: SampleCacheEntry | null;
}

export function createRenderScratch(): RenderScratch | null {
  if (typeof document === "undefined") return null;
  const sampleCanvas = document.createElement("canvas");
  const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  const ditherCanvas = document.createElement("canvas");
  const ditherCtx = ditherCanvas.getContext("2d");
  const maskCanvas = document.createElement("canvas");
  const maskCtx = maskCanvas.getContext("2d");
  if (!sampleCtx || !ditherCtx || !maskCtx) return null;
  return { sampleCanvas, sampleCtx, ditherCanvas, ditherCtx, maskCanvas, maskCtx, cache: null };
}

function parseObjectPosition(str: string): [number, number] {
  const parts = str.trim().split(/\s+/);
  const parsePart = (tok: string | undefined, fallback: number): number => {
    if (!tok) return fallback;
    if (tok === "left" || tok === "top") return 0;
    if (tok === "right" || tok === "bottom") return 1;
    if (tok === "center") return 0.5;
    const n = parseFloat(tok);
    return Number.isFinite(n) ? clamp(n / 100, 0, 1) : fallback;
  };
  return [parsePart(parts[0], 0.5), parsePart(parts[1], 0.5)];
}

function drawCoverFitted(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  dstW: number,
  dstH: number,
  objectPosition: string,
  backgroundColor: string,
): boolean {
  if (source instanceof HTMLImageElement && !source.complete) return false;
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (srcW <= 0 || srcH <= 0) return false;

  const [posX, posY] = parseObjectPosition(objectPosition);
  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) * posX;
  } else {
    sh = srcW / dstAspect;
    sy = (srcH - sh) * posY;
  }

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, dstW, dstH);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dstW, dstH);
  return true;
}

function computeLuminancePercentiles(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): [number, number] {
  const total = width * height;
  if (total === 0) return [0, 1];

  const targetSamples = 12000;
  const stride = Math.max(1, Math.floor(total / targetSamples));
  const count = Math.ceil(total / stride);
  const values = new Float32Array(count);

  let idx = 0;
  for (let p = 0; p < total && idx < count; p += stride) {
    const o = p * 4;
    values[idx++] = luminance(data[o], data[o + 1], data[o + 2]);
  }

  const slice = idx < count ? values.subarray(0, idx) : values;
  slice.sort();
  const n = slice.length;
  return [slice[Math.floor(0.08 * (n - 1))], slice[Math.floor(0.92 * (n - 1))]];
}

function computeScanPosition(time: number): number {
  const cycle = ((time % 6.4) + 6.4) % 6.4;
  const phase = cycle / 6.4;
  const eased =
    phase < 0.5 ? 2 * phase * phase : 1 - Math.pow(-2 * phase + 2, 2) / 2;
  return -0.18 + eased * 1.36;
}

function renderAscii(
  ctx: CanvasRenderingContext2D,
  scratch: RenderScratch,
  sampleData: Uint8ClampedArray,
  sw: number,
  sh: number,
  boxW: number,
  boxH: number,
  settings: EffectSettings,
  isDark: boolean,
  isLightBackdrop: boolean,
  low: number,
  high: number,
  motion?: EffectMotionState,
): void {
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(scratch.sampleCanvas, 0, 0, boxW, boxH);
  drawMaskGradient(ctx, scratch, boxW, boxH, settings.mask, isDark, motion, isLightBackdrop);

  const s = settings.strength / 100;
  const maxFont = boxW < 720 ? 22 : 24;
  const fontPx = Math.round(range(settings.size, 7, maxFont));
  ctx.font = `${fontPx}px ${ASCII_FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let widestGlyph = 0;
  for (let i = 2; i < ASCII_CHARS.length; i++) {
    const w = ctx.measureText(ASCII_CHARS[i]).width;
    if (w > widestGlyph) widestGlyph = w;
  }
  const atMetrics = ctx.measureText("@");
  const measuredAtHeight =
    (atMetrics.actualBoundingBoxAscent || 0) + (atMetrics.actualBoundingBoxDescent || 0);
  const atHeight = measuredAtHeight > 0 ? measuredAtHeight : fontPx;

  const xStep = Math.max(range(settings.spacing, 8, 24), widestGlyph * 1.08);
  const lineHeight = Math.max(range(settings.spacing, 9, 26), atHeight * 1.12, fontPx * 1.04);

  const darkInk = settings.inkTone === "shadows";
  const span = high - low;
  const mix = 0.72 + 0.14 * s;
  const black = 0.22 * s;
  const white = 1 - 0.08 * s;
  const curveSpan = Math.max(0.001, white - black);

  const animated = Boolean(motion?.active);
  const scanPos = animated && motion ? computeScanPosition(motion.time) : -2;
  const entryFrontY = animated && motion ? (motion.entrance * 1.24 - 0.12) * boxH : boxH * 2;
  const pxHover = motion ? motion.pointerX * boxW : -999;
  const pyHover = motion ? motion.pointerY * boxH : -999;
  const hoverAmt = animated && motion ? motion.hover : 0;
  const invHoverRadSq = 1 / Math.max(1, Math.pow(Math.min(boxW, boxH) * 0.34, 2));

  for (let cy = lineHeight * 0.5; cy < boxH; cy += lineHeight) {
    if (animated && cy > entryFrontY + 32) continue;
    const entryGain = animated ? clamp((entryFrontY - cy) / 48 + 0.5, 0, 1) : 1;
    const entryCrest =
      animated && motion && motion.entrance < 0.995
        ? Math.exp(-Math.pow((cy - entryFrontY) / 26, 2))
        : 0;

    const py = clamp(Math.floor((cy / boxH) * sh), 0, sh - 1);
    const rowOff = py * sw;
    const ny = cy / boxH;

    for (let cx = xStep * 0.5; cx < boxW; cx += xStep) {
      const px = clamp(Math.floor((cx / boxW) * sw), 0, sw - 1);
      const o = (rowOff + px) * 4;
      const r = sampleData[o];
      const g = sampleData[o + 1];
      const b = sampleData[o + 2];

      const L = luminance(r, g, b);
      const raw = darkInk ? 1 - L : L;
      const normalized =
        span < 0.025 ? raw : clamp(darkInk ? (high - L) / span : (L - low) / span, 0, 1);
      const t = raw * (1 - mix) + normalized * mix;
      const lev = clamp((t - black) / curveSpan, 0, 1);
      const smooth = lev * lev * (3 - 2 * lev);
      let tone = lev * (1 - s) + smooth * s;

      let scanWave = 0;
      let lensBoost = 0;
      if (animated) {
        const diag = 0.72 * (cx / boxW) + 0.28 * ny;
        const dScan = (diag - scanPos) / 0.095;
        if (Math.abs(dScan) < 2.6) {
          scanWave = Math.exp(-dScan * dScan);
        }
        if (hoverAmt > 0.01) {
          const dx = cx - pxHover;
          const dy = cy - pyHover;
          const distSq = (dx * dx + dy * dy) * invHoverRadSq;
          if (distSq < 3.2) {
            lensBoost = hoverAmt * Math.exp(-distSq * 1.45);
          }
        }
        if (tone > 0.025) {
          tone = clamp(tone + scanWave * 0.13 + lensBoost * 0.16 + entryCrest * 0.18, 0, 1);
        }
      }

      if (tone <= 0.02) continue;

      const ch = ASCII_CHARS[Math.round(tone * 16)];
      if (!ch || ch === " ") continue;

      const [h, sat, val] = rgbToHsv(r, g, b);
      const isOriginal = settings.palette === "original";
      const chromaTrust = isOriginal ? clamp((val - 0.1) / 0.3, 0.12, 1) : 1;
      const liftExtra = scanWave * 0.14 + lensBoost * 0.12 + entryCrest * 0.16;

      let liftedVal: number;
      let liftedSat: number;
      if (isDark) {
        const darkFloor = 0.52 + 0.22 * tone;
        liftedVal = clamp(
          Math.max(darkFloor, val + (1 - val) * (0.34 + 0.2 * s + 0.24 * tone + liftExtra)),
          0.42,
          0.95,
        );
        liftedSat = clamp(
          sat * chromaTrust * (isOriginal ? 0.52 + 0.14 * s : 1 + 0.12 + 0.16 * s),
          0,
          1,
        );
      } else {
        liftedVal = darkInk && isOriginal
          ? clamp(val * (0.48 + 0.18 * (1 - tone)) + liftExtra * 0.22, 0.08, 0.62)
          : clamp(val + (1 - val) * (0.24 + 0.18 * s + 0.24 * tone + liftExtra), 0, 1);
        liftedSat = clamp(
          sat * chromaTrust * (isOriginal ? 0.72 + 0.18 * s : 1 + 0.16 + 0.2 * s + scanWave * 0.12),
          0,
          1,
        );
      }

      let [ir, ig, ib] = hsvToRgb(h, liftedSat, liftedVal);

      const accentMix = clamp(scanWave * 0.56 + lensBoost * 0.44 + entryCrest * 0.5, 0, 0.72);
      if (accentMix > 0.02 && isOriginal) {
        const ar = isDark ? 185 : 80;
        const ag = isDark ? 187 : 83;
        const ab = isDark ? 240 : 168;
        ir = Math.round(ir + (ar - ir) * accentMix);
        ig = Math.round(ig + (ag - ig) * accentMix);
        ib = Math.round(ib + (ab - ib) * accentMix);
      }

      const themeAlphaScale = isDark ? 0.58 : 0.62;
      const baseAlpha = clamp(
        (0.08 + 0.62 * tone) * (0.68 + 0.32 * s) * themeAlphaScale,
        0.04,
        0.78,
      );
      const alpha = clamp((baseAlpha + scanWave * 0.22 + lensBoost * 0.22) * entryGain, 0, 0.94);

      ctx.fillStyle = `rgba(${ir}, ${ig}, ${ib}, ${alpha.toFixed(3)})`;
      ctx.fillText(ch, cx, cy);
    }
  }
}

export function renderEffectToCanvas(
  targetCanvas: HTMLCanvasElement,
  scratch: RenderScratch,
  source: HTMLImageElement | HTMLVideoElement,
  boxW: number,
  boxH: number,
  settings: EffectSettings,
  isDark: boolean,
  objectPosition = "50% 50%",
  motion?: EffectMotionState,
  backgroundColor = "#ffffff",
): boolean {
  if (boxW < 2 || boxH < 2) return false;

  const rawDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const maxDimScale = Math.min(2048 / boxW, 2048 / boxH);
  const scale = Math.min(rawDpr, 1.6, maxDimScale);
  const pw = Math.max(1, Math.round(boxW * scale));
  const ph = Math.max(1, Math.round(boxH * scale));

  if (targetCanvas.width !== pw || targetCanvas.height !== ph) {
    targetCanvas.width = pw;
    targetCanvas.height = ph;
  }

  const ctx = targetCanvas.getContext("2d");
  if (!ctx) return false;

  const longSide = Math.max(boxW, boxH);
  const sampleRatio = 480 / longSide;
  const sw = Math.max(1, Math.round(boxW * sampleRatio));
  const sh = Math.max(1, Math.round(boxH * sampleRatio));

  const isVideo = source instanceof HTMLVideoElement;
  const srcKey = isVideo ? "" : source.currentSrc || source.src;
  const c = scratch.cache;
  const cacheHit =
    !isVideo &&
    c !== null &&
    c.srcKey === srcKey &&
    c.sw === sw &&
    c.sh === sh &&
    c.palette === settings.palette &&
    c.objectPosition === objectPosition &&
    c.isDark === isDark &&
    c.backgroundColor === backgroundColor;

  let sampleData: Uint8ClampedArray;
  let low: number;
  let high: number;
  let isLightBackdrop: boolean;

  if (cacheHit && c) {
    sampleData = c.data;
    low = c.low;
    high = c.high;
    isLightBackdrop = c.isLightBackdrop;
  } else {
    if (scratch.sampleCanvas.width !== sw || scratch.sampleCanvas.height !== sh) {
      scratch.sampleCanvas.width = sw;
      scratch.sampleCanvas.height = sh;
    }
    if (!drawCoverFitted(scratch.sampleCtx, source, sw, sh, objectPosition, backgroundColor)) {
      return false;
    }

    const imgData = scratch.sampleCtx.getImageData(0, 0, sw, sh);
    sampleData = imgData.data;
    isLightBackdrop = detectLightBackdrop(sampleData, sw, sh);

    if (settings.palette !== "original") {
      const lut = buildPaletteLut(settings.palette);
      for (let i = 0; i < sampleData.length; i += 4) {
        const idx = clamp(
          Math.round(luminance(sampleData[i], sampleData[i + 1], sampleData[i + 2]) * 255),
          0,
          255,
        );
        const lo = idx * 3;
        sampleData[i] = lut[lo];
        sampleData[i + 1] = lut[lo + 1];
        sampleData[i + 2] = lut[lo + 2];
        sampleData[i + 3] = 255;
      }
      scratch.sampleCtx.putImageData(imgData, 0, 0);
    } else {
      gradeSampleForTheme(sampleData, isDark, isLightBackdrop);
      scratch.sampleCtx.putImageData(imgData, 0, 0);
    }

    [low, high] = computeLuminancePercentiles(sampleData, sw, sh);
    if (!isVideo) {
      scratch.cache = {
        srcKey,
        sw,
        sh,
        palette: settings.palette,
        objectPosition,
        isDark,
        backgroundColor,
        isLightBackdrop,
        data: sampleData,
        low,
        high,
      };
    }
  }

  ctx.save();
  ctx.setTransform(pw / boxW, 0, 0, ph / boxH, 0, 0);
  ctx.clearRect(0, 0, boxW, boxH);

  if (settings.filter === "ascii") {
    renderAscii(
      ctx,
      scratch,
      sampleData,
      sw,
      sh,
      boxW,
      boxH,
      settings,
      isDark,
      isLightBackdrop,
      low,
      high,
      motion,
    );
  } else {
    renderDitherFrame(
      ctx,
      scratch,
      sampleData,
      sw,
      sh,
      boxW,
      boxH,
      settings,
      isDark,
      computeScanPosition,
      (dCtx, dScratch, w, h, maskVal, dark, m) =>
        drawMaskGradient(dCtx, dScratch, w, h, maskVal, dark, m, isLightBackdrop),
      motion,
    );
  }

  ctx.restore();
  return true;
}
