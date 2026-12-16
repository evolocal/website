import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [
        "rel-atomic",
        "rel-tight",
        "rel-group",
        "rel-cluster",
        "rel-block",
        "rel-section",
        "rel-split",
        "rel-chapter",
        "rel-band",
        "inset-page-x",
        "inset-page-y",
        "inset-plate",
        "inset-surface",
        "inset-surface-sm",
        "inset-nested",
        "inset-nested-sm",
        "inset-row-y",
        "inset-row-compact-y",
        "inset-control-x",
        "inset-control-compact-x",
        "inset-control-y",
        "inset-control-compact-y",
        "inset-micro-x",
        "inset-micro-tight-x",
        "inset-micro-y",
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
