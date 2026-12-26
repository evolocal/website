export interface WordmarkPalette {
  isDark: boolean;
  ink: [number, number, number];
  accent: [number, number, number];
  fontFamily: string;
}

export interface ParticleField {
  count: number;
  hx: Float32Array;
  hy: Float32Array;
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  tone: Float32Array;
  size: Float32Array;
  xNorm: Float32Array;
  yNorm: Float32Array;
  seed: Float32Array;
}

export const INK_BUCKETS = 6;
export const ACCENT_BUCKETS = 4;

function parseColorRgb(str: string, fallback: [number, number, number]): [number, number, number] {
  if (!str) return fallback;
  const c = document.createElement("canvas");
  c.width = 1;
  c.height = 1;
  const ctx = c.getContext("2d");
  if (!ctx) return fallback;
  ctx.fillStyle = str;
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

export function readWordmarkPalette(el: HTMLElement): WordmarkPalette {
  const cs = getComputedStyle(el);
  const isDark = document.documentElement.classList.contains("dark");
  return {
    isDark,
    ink: parseColorRgb(
      cs.getPropertyValue("--vc-ink").trim() || cs.getPropertyValue("--ink").trim(),
      isDark ? [236, 235, 239] : [22, 24, 26],
    ),
    accent: parseColorRgb(
      cs.getPropertyValue("--vc-accent").trim() || cs.getPropertyValue("--seal").trim(),
      isDark ? [185, 187, 240] : [80, 83, 168],
    ),
    fontFamily:
      cs.getPropertyValue("--vc-display").trim() ||
      '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  };
}

export function buildWordmarkStyles(palette: WordmarkPalette): {
  inkStyles: string[];
  accentStyles: string[];
} {
  const [ir, ig, ib] = palette.ink;
  const [ar, ag, ab] = palette.accent;
  const maxInkAlpha = palette.isDark ? 0.68 : 0.72;
  const minInkAlpha = palette.isDark ? 0.08 : 0.09;

  const inkStyles: string[] = [];
  for (let b = 0; b < INK_BUCKETS; b++) {
    const t = b / (INK_BUCKETS - 1);
    const a = minInkAlpha + (maxInkAlpha - minInkAlpha) * t;
    inkStyles.push(`rgba(${ir},${ig},${ib},${a.toFixed(3)})`);
  }

  const accentStyles: string[] = [];
  for (let b = 0; b < ACCENT_BUCKETS; b++) {
    const mix = 0.35 + (b / (ACCENT_BUCKETS - 1)) * 0.65;
    const r = Math.round(ir + (ar - ir) * mix);
    const g = Math.round(ig + (ag - ig) * mix);
    const bl = Math.round(ib + (ab - ib) * mix);
    const a = (palette.isDark ? 0.42 : 0.46) + mix * 0.4;
    accentStyles.push(`rgba(${r},${g},${bl},${a.toFixed(3)})`);
  }

  return { inkStyles, accentStyles };
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function measureTightWidth(ctx: CanvasRenderingContext2D, text: string, tracking: number): number {
  const chars = Array.from(text);
  let total = 0;
  for (let i = 0; i < chars.length; i++) {
    total += ctx.measureText(chars[i]).width;
  }
  return total + tracking * Math.max(0, chars.length - 1);
}

function drawTightWordmark(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  baselineY: number,
  tracking: number,
) {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((acc, cw) => acc + cw, 0) + tracking * Math.max(0, chars.length - 1);
  let cursor = centerX - totalWidth * 0.5;
  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    ctx.strokeText(chars[i], cursor, baselineY);
    ctx.fillText(chars[i], cursor, baselineY);
    cursor += widths[i] + tracking;
  }
}

export function buildStippleField(
  width: number,
  height: number,
  text: string,
  fontFamily: string,
): ParticleField {
  const off = document.createElement("canvas");
  const w = Math.max(120, Math.floor(width));
  const h = Math.max(48, Math.floor(height));
  off.width = w;
  off.height = h;
  const ctx = off.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return {
      count: 0,
      hx: new Float32Array(0),
      hy: new Float32Array(0),
      x: new Float32Array(0),
      y: new Float32Array(0),
      vx: new Float32Array(0),
      vy: new Float32Array(0),
      tone: new Float32Array(0),
      size: new Float32Array(0),
      xNorm: new Float32Array(0),
      yNorm: new Float32Array(0),
      seed: new Float32Array(0),
    };
  }

  let fontSize = Math.min(h * 1.15, w * 0.21);
  ctx.font = `500 ${fontSize}px ${fontFamily}`;
  const probeWidth = measureTightWidth(ctx, text, -fontSize * 0.036);
  if (probeWidth > 0) {
    fontSize = Math.min(h * 1.24, fontSize * ((w * 0.98) / probeWidth));
  }

  const tracking = -fontSize * 0.036;
  ctx.clearRect(0, 0, w, h);
  ctx.font = `500 ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000000";
  ctx.strokeStyle = "#000000";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2.2, fontSize * 0.064);

  drawTightWordmark(ctx, text, w * 0.5, h * 0.975, tracking);

  const img = ctx.getImageData(0, 0, w, h).data;

  let minY = h;
  let maxY = 0;
  for (let y = 0; y < h; y += 2) {
    const row = y * w;
    for (let x = 0; x < w; x += 3) {
      if (img[(row + x) * 4 + 3] > 80) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const spanY = Math.max(12, maxY - minY);

  const step = w >= 1080 ? 1.85 : w >= 680 ? 1.55 : 1.15;
  const dotBase = w >= 1080 ? 1.65 : w >= 680 ? 1.4 : 1.05;
  const rand = createRng(20260414);

  const tmpHx: number[] = [];
  const tmpHy: number[] = [];
  const tmpTone: number[] = [];
  const tmpSize: number[] = [];
  const tmpXNorm: number[] = [];
  const tmpYNorm: number[] = [];
  const tmpSeed: number[] = [];

  for (let gy = minY; gy <= maxY; gy += step) {
    const iy = Math.min(h - 1, Math.floor(gy));
    const row = iy * w;
    const yNorm = Math.min(1, Math.max(0, (gy - minY) / spanY));

    const fadeStart = Math.max(0, (yNorm - 0.36) / 0.64);
    const keepProb = 0.96 * (1 - 0.8 * Math.pow(fadeStart, 1.45));
    const scatter = 0.68 + Math.pow(yNorm, 1.3) * 1.45;

    for (let gx = 0; gx < w; gx += step) {
      const ix = Math.min(w - 1, Math.floor(gx));
      const a = img[(row + ix) * 4 + 3];
      if (a < 70) continue;
      if (rand() > keepProb) continue;

      const isEdge = a < 215;
      if (isEdge && rand() > 0.68) continue;

      const px = gx + (rand() - 0.5) * step * scatter;
      const py = gy + (rand() - 0.5) * step * scatter;

      const topHold = 1 - Math.pow(fadeStart, 1.2) * 0.84;
      const grainJitter = 0.45 + rand() * 0.55;
      const edgeFactor = isEdge ? 0.62 : 1;
      const toneVal = Math.max(0.06, Math.min(1, topHold * grainJitter * edgeFactor));

      tmpHx.push(px);
      tmpHy.push(py);
      tmpTone.push(toneVal);
      tmpSize.push(dotBase * (0.78 + rand() * 0.62) * (1 - fadeStart * 0.24));
      tmpXNorm.push(px / w);
      tmpYNorm.push(yNorm);
      tmpSeed.push(rand());
    }
  }

  const count = tmpHx.length;
  return {
    count,
    hx: Float32Array.from(tmpHx),
    hy: Float32Array.from(tmpHy),
    x: Float32Array.from(tmpHx),
    y: Float32Array.from(tmpHy),
    vx: new Float32Array(count),
    vy: new Float32Array(count),
    tone: Float32Array.from(tmpTone),
    size: Float32Array.from(tmpSize),
    xNorm: Float32Array.from(tmpXNorm),
    yNorm: Float32Array.from(tmpYNorm),
    seed: Float32Array.from(tmpSeed),
  };
}
