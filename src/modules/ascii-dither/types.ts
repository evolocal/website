export type FilterMode = "ascii" | "dither";

type NeutralPaletteId = "original" | "mono";
type ChromaticPaletteId = "meadow" | "blue" | "amber" | "lavender";
export type PaletteId = NeutralPaletteId | ChromaticPaletteId;

export type InkTone = "shadows" | "highlights";

export interface EffectSettings {
  filter: FilterMode;
  mask: number;
  palette: PaletteId;
  inkTone: InkTone;
  strength: number;
  size: number;
  spacing: number;
}

export interface PaletteSpec {
  id: Exclude<PaletteId, "original">;
  label: string;
  stops: readonly [string, string, string, string];
}

export const PALETTE_POSITIONS = [0, 0.4, 0.74, 1] as const;

export const PALETTES: readonly PaletteSpec[] = [
  { id: "meadow", label: "Meadow", stops: ["#2B361F", "#677D45", "#AEBA78", "#E5E1BD"] },
  { id: "blue", label: "Blue", stops: ["#192A4D", "#326AC5", "#A2C2F1", "#EDF3FC"] },
  { id: "amber", label: "Amber", stops: ["#3C200F", "#A74C15", "#EF9A46", "#F7E7CA"] },
  { id: "lavender", label: "Lavender", stops: ["#292144", "#6552AB", "#B3A5E4", "#F0ECFB"] },
  { id: "mono", label: "Mono", stops: ["#151515", "#575757", "#A6A6A6", "#ECECEC"] },
] as const;

export const RECOMMENDED_SETTINGS: Record<FilterMode, EffectSettings> = {
  ascii: {
    filter: "ascii",
    mask: 90,
    palette: "original",
    inkTone: "shadows",
    strength: 100,
    size: 37,
    spacing: 0,
  },
  dither: {
    filter: "dither",
    mask: 88,
    palette: "original",
    inkTone: "shadows",
    strength: 100,
    size: 15,
    spacing: 0,
  },
};

export function createInitialFilterMap(): Record<FilterMode, EffectSettings> {
  return {
    ascii: { ...RECOMMENDED_SETTINGS.ascii },
    dither: { ...RECOMMENDED_SETTINGS.dither },
  };
}

export function range(v: number, a: number, b: number): number {
  return a + ((b - a) * v) / 100;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

const lutCache = new Map<Exclude<PaletteId, "original">, Uint8Array>();

export function buildPaletteLut(paletteId: Exclude<PaletteId, "original">): Uint8Array {
  const cached = lutCache.get(paletteId);
  if (cached) return cached;

  const spec = PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0];
  const rgbStops = spec.stops.map(hexToRgb);
  const lut = new Uint8Array(256 * 3);

  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let seg = 0;
    while (seg < 2 && t > PALETTE_POSITIONS[seg + 1]) {
      seg++;
    }
    const t0 = PALETTE_POSITIONS[seg];
    const t1 = PALETTE_POSITIONS[seg + 1];
    const frac = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 0;
    const c0 = rgbStops[seg];
    const c1 = rgbStops[seg + 1];

    lut[i * 3] = Math.round(c0[0] + (c1[0] - c0[0]) * frac);
    lut[i * 3 + 1] = Math.round(c0[1] + (c1[1] - c0[1]) * frac);
    lut[i * 3 + 2] = Math.round(c0[2] + (c1[2] - c0[2]) * frac);
  }

  lutCache.set(paletteId, lut);
  return lut;
}

export function maskStopOpacity(v: number, basePct: number): number {
  const clamped = clamp(v, 0, 100);
  const pct =
    clamped <= 50
      ? basePct * Math.pow(clamped / 50, 1.08)
      : basePct + (100 - basePct) * Math.pow((clamped - 50) / 50, 1.08);
  return clamp(pct / 100, 0, 1);
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = v - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  const sector = Math.floor(h * 6) % 6;
  if (sector === 0) [rp, gp, bp] = [c, x, 0];
  else if (sector === 1) [rp, gp, bp] = [x, c, 0];
  else if (sector === 2) [rp, gp, bp] = [0, c, x];
  else if (sector === 3) [rp, gp, bp] = [0, x, c];
  else if (sector === 4) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];

  return [
    Math.round(clamp((rp + m) * 255, 0, 255)),
    Math.round(clamp((gp + m) * 255, 0, 255)),
    Math.round(clamp((bp + m) * 255, 0, 255)),
  ];
}
