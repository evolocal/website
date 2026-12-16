import { cn } from "@/lib/utils";
import { getToolLogo, toolMonogram } from "@/modules/content/tool-logos";

import "./tool-logo.css";

export type ToolLogoSize = "xs" | "sm" | "md" | "lg";

const SIZE_CONFIG: Record<ToolLogoSize, { box: string; imgSize: number; text: string }> = {
  xs: { box: "h-6 w-6 p-0", imgSize: 20, text: "text-[10px]" },
  sm: { box: "h-8 w-8 p-inset-micro-tight-x", imgSize: 24, text: "text-[11px]" },
  md: { box: "h-10 w-10 p-inset-micro-tight-x", imgSize: 32, text: "text-xs" },
  lg: { box: "h-13 w-13 p-inset-micro-x sm:h-14 sm:w-14", imgSize: 40, text: "text-sm" },
};

export interface ToolLogoProps {
  slug: string;
  name: string;
  size?: ToolLogoSize;
  eager?: boolean;
  className?: string;
}

export function ToolLogo({ slug, name, size = "md", eager = false, className }: ToolLogoProps) {
  const asset = getToolLogo(slug);
  const { box, imgSize, text } = SIZE_CONFIG[size];

  if (!asset) {
    return (
      <span
        className={cn("tool-logo", box, className)}
        data-fallback="true"
        aria-hidden="true"
      >
        <span className={cn("tool-logo__monogram", text)}>{toolMonogram(name)}</span>
      </span>
    );
  }

  return (
    <span
      className={cn("tool-logo", box, className)}
      data-tone={asset.tone ?? "normal"}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={asset.src}
        alt=""
        width={imgSize}
        height={imgSize}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        className="tool-logo__img"
      />
    </span>
  );
}
