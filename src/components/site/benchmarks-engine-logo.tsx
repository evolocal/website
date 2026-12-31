import { Server } from "lucide-react";

import { cn } from "@/lib/utils";
import { resolveEngineLogo } from "@/modules/community/engine-logos";

import "./engine-logo.css";

export type EngineLogoSize = "xs" | "sm" | "md";

export type EngineInlineTone = "seal" | "ink" | "ink-2" | "inherit";

const ENGINE_LOGO_SIZES: Record<
  EngineLogoSize,
  { box: string; wideBox: string; imgSize: number; wideWidth: number }
> = {
  xs: { box: "h-3.5 w-3.5", wideBox: "h-3.5 w-5", imgSize: 14, wideWidth: 20 },
  sm: { box: "h-4 w-4", wideBox: "h-4 w-6", imgSize: 16, wideWidth: 24 },
  md: { box: "h-5 w-5", wideBox: "h-5 w-7", imgSize: 20, wideWidth: 28 },
};

const ENGINE_INLINE_TONES: Record<EngineInlineTone, string> = {
  seal: "text-seal",
  ink: "text-ink",
  "ink-2": "text-ink-2",
  inherit: "",
};

export interface EngineLogoProps {
  engine: string;
  size?: EngineLogoSize;
  className?: string;
}

interface EngineInlineStyleProps {
  size?: EngineLogoSize;
  tone?: EngineInlineTone;
  className?: string;
}

interface EngineInlineTextProps {
  strong?: boolean;
  truncate?: boolean;
}

export interface EngineInlineProps extends EngineInlineStyleProps, EngineInlineTextProps {
  engine: string;
}

export function EngineLogo({ engine, size = "xs", className }: EngineLogoProps) {
  const normalized = engine.trim().toLowerCase();
  const asset = resolveEngineLogo(engine);
  const { box, wideBox, imgSize, wideWidth } = ENGINE_LOGO_SIZES[size];

  if (!asset) {
    return (
      <span
        className={cn("engine-logo", box, "text-ink-3", className)}
        data-engine-logo={normalized}
        data-fallback="true"
        aria-hidden="true"
      >
        <Server size={imgSize} strokeWidth={1.5} className="shrink-0" />
      </span>
    );
  }

  const boxClass = asset.wide ? wideBox : box;
  const imgWidth = asset.wide ? wideWidth : imgSize;

  return (
    <span
      className={cn("engine-logo", boxClass, className)}
      data-engine-logo={normalized}
      data-mono={asset.monochrome ? "true" : "false"}
      data-deep-color={asset.deepColor ? "true" : "false"}
      data-wide={asset.wide ? "true" : undefined}
      aria-hidden="true"
    >
      {asset.darkSrc ? (
        <>
          <img
            src={asset.src}
            alt=""
            width={imgWidth}
            height={imgSize}
            decoding="async"
            className="engine-logo__img engine-logo__img--light"
          />
          <img
            src={asset.darkSrc}
            alt=""
            width={imgWidth}
            height={imgSize}
            decoding="async"
            className="engine-logo__img engine-logo__img--dark"
          />
        </>
      ) : (
        <img
          src={asset.src}
          alt=""
          width={imgWidth}
          height={imgSize}
          decoding="async"
          className="engine-logo__img"
        />
      )}
    </span>
  );
}

export function EngineInline({
  engine,
  size = "xs",
  tone = "seal",
  strong = false,
  truncate = false,
  className,
}: EngineInlineProps) {
  const trimmed = engine.trim();
  if (!trimmed) return null;

  const labelClass = cn(ENGINE_INLINE_TONES[tone], truncate && "min-w-0 truncate") || undefined;

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-rel-atomic align-middle", className)}>
      <EngineLogo engine={trimmed} size={size} />
      {strong ? (
        <strong className={labelClass}>{trimmed}</strong>
      ) : (
        <span className={labelClass}>{trimmed}</span>
      )}
    </span>
  );
}
