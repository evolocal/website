"use client";

import { useId } from "react";

import {
  PALETTES,
  type EffectSettings,
  type FilterMode,
  type InkTone,
  type PaletteId,
} from "@/modules/ascii-dither/types";

interface EffectPanelPreviewProps {
  originalPreviewSrc?: string;
  originalObjectPosition?: string;
  className?: string;
}

export interface EffectPanelProps extends EffectPanelPreviewProps {
  settings: EffectSettings;
  onChange: (patch: Partial<EffectSettings>) => void;
  onFilterChange: (next: FilterMode) => void;
  onReset: () => void;
  ariaLabel?: string;
}

interface SliderRowProps {
  id: string;
  label: string;
  value: number;
  suffix?: string;
  onChange: (next: number) => void;
}

function SliderRow({ id, label, value, suffix = "", onChange }: SliderRowProps) {
  return (
    <div className="ef-row">
      <label htmlFor={id} className="ef-row__label">
        {label}
      </label>
      <div className="ef-slider-wrap">
        <div
          className="ef-slider-track"
          style={{ "--pct": value / 100 } as React.CSSProperties}
          aria-hidden="true"
        >
          <div className="ef-slider-fill" />
          <span className="ef-slider-snap" />
          <span className="ef-slider-thumb" />
        </div>
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={1}
          value={value}
          className="ef-slider-input"
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="ef-num-box">
          {value}
          {suffix}
        </span>
      </div>
    </div>
  );
}

export function EffectPanel({
  settings,
  onChange,
  onFilterChange,
  onReset,
  originalPreviewSrc,
  originalObjectPosition = "50% 50%",
  className = "",
  ariaLabel = "Image effect controls",
}: EffectPanelProps) {
  const uid = useId();
  const isAscii = settings.filter === "ascii";

  const swatchItems: readonly { id: PaletteId; label: string; style: React.CSSProperties }[] = [
    {
      id: "original",
      label: "Original",
      style: originalPreviewSrc
        ? {
            backgroundImage: `url(${originalPreviewSrc})`,
            backgroundSize: "cover",
            backgroundPosition: originalObjectPosition,
          }
        : {},
    },
    ...PALETTES.map((p) => ({
      id: p.id as PaletteId,
      label: p.label,
      style: {
        background: `linear-gradient(135deg, ${p.stops[1]} 0%, ${p.stops[2]} 100%)`,
      },
    })),
  ];

  const toneOptions: readonly { id: InkTone; label: string }[] = [
    { id: "shadows", label: "Shadows" },
    { id: "highlights", label: "Highlights" },
  ];

  return (
    <section className={`ef-panel ${className}`.trim()} aria-label={ariaLabel}>
      <SliderRow
        id={`${uid}-mask`}
        label="Mask effect"
        value={settings.mask}
        onChange={(mask) => onChange({ mask })}
      />

      <div className="ef-row">
        <span className="ef-row__label">Filter</span>
        <div
          className="ef-seg"
          role="tablist"
          aria-label="Filter mode"
          style={{ "--seg-idx": settings.filter === "ascii" ? 0 : 1 } as React.CSSProperties}
        >
          <span className="ef-seg__pill" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={settings.filter === "ascii"}
            className="ef-seg__btn"
            onClick={() => onFilterChange("ascii")}
          >
            ASCII
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={settings.filter === "dither"}
            className="ef-seg__btn"
            onClick={() => onFilterChange("dither")}
          >
            Dither
          </button>
        </div>
      </div>

      <div className="ef-row">
        <span className="ef-row__label">Color</span>
        <div className="ef-swatches" role="radiogroup" aria-label="Color palette">
          {swatchItems.map((sw) => {
            const selected = settings.palette === sw.id;
            return (
              <button
                key={sw.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={sw.label}
                title={sw.label}
                className="ef-swatch"
                style={sw.style}
                onClick={() => onChange({ palette: sw.id })}
              />
            );
          })}
        </div>
      </div>

      {isAscii && (
        <div className="ef-row">
          <span className="ef-row__label">Sample tones</span>
          <div
            className="ef-seg"
            role="radiogroup"
            aria-label="Sample tones"
            style={{ "--seg-idx": settings.inkTone === "shadows" ? 0 : 1 } as React.CSSProperties}
          >
            <span className="ef-seg__pill" aria-hidden="true" />
            {toneOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={settings.inkTone === opt.id}
                className="ef-seg__btn"
                onClick={() => onChange({ inkTone: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <SliderRow
        id={`${uid}-strength`}
        label="Sampling strength"
        value={settings.strength}
        onChange={(strength) => onChange({ strength })}
      />

      <SliderRow
        id={`${uid}-size`}
        label="Size"
        value={settings.size}
        onChange={(size) => onChange({ size })}
      />

      <SliderRow
        id={`${uid}-spacing`}
        label="Spacing"
        value={settings.spacing}
        suffix="%"
        onChange={(spacing) => onChange({ spacing })}
      />

      <div className="ef-panel__foot">
        <button type="button" className="ef-reset-btn" onClick={onReset}>
          Reset to recommended
        </button>
      </div>
    </section>
  );
}
