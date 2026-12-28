import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type FactNeutralTone = "default" | "muted";
type FactSignalTone = "amber" | "red" | "seal";
export type FactTone = FactNeutralTone | FactSignalTone;

const TONE_CLASS: Record<FactTone, string> = {
  default: "text-ink",
  muted: "text-ink-2",
  amber: "text-amber",
  red: "text-red",
  seal: "text-seal",
};

interface FactItemLayoutData {
  key?: string;
  fullWidth?: boolean;
}

interface FactItemValueData {
  hint?: ReactNode;
  mono?: boolean;
  tabular?: boolean;
}

interface FactItemToneData {
  tone?: FactTone;
}

export interface FactItemData extends FactItemLayoutData, FactItemValueData, FactItemToneData {
  label: ReactNode;
  value: ReactNode;
}

export interface FactItemProps extends Omit<FactItemData, "key"> {
  className?: string;
}

export function FactItem({
  label,
  value,
  hint,
  fullWidth = false,
  mono = false,
  tabular = true,
  tone = "default",
  className,
}: FactItemProps) {
  return (
    <div className={cn("min-w-0", fullWidth && "col-span-full", className)}>
      <dt className="font-mono text-[11px] leading-4 tracking-[0.08em] text-ink-3 uppercase">
        {label}
      </dt>
      <dd
        className={cn(
          "mt-rel-atomic min-w-0 break-words text-sm leading-5",
          mono && "font-mono text-[13px]",
          tabular && "tabular-nums",
          TONE_CLASS[tone],
        )}
      >
        {value}
        {hint !== undefined && hint !== null && (
          <div className="mt-rel-atomic text-xs leading-5 text-ink-3">{hint}</div>
        )}
      </dd>
    </div>
  );
}

interface FactGridContentProps {
  items?: readonly FactItemData[];
  children?: ReactNode;
}

interface FactGridStyleProps {
  columns?: 2 | 3;
  surface?: "none" | "subtle";
  bleed?: boolean;
}

interface FactGridDensityProps {
  density?: "default" | "compact";
}

interface FactGridClassProps {
  className?: string;
  listClassName?: string;
}

export type FactGridProps = FactGridContentProps &
  FactGridStyleProps &
  FactGridDensityProps &
  FactGridClassProps;

export function FactGrid({
  items,
  children,
  columns = 3,
  surface = "none",
  bleed = false,
  density = "default",
  className,
  listClassName,
}: FactGridProps) {
  const isSubtle = surface === "subtle";
  const isCompact = density === "compact";

  return (
    <div
      className={cn(
        "@container",
        isSubtle &&
          (isCompact
            ? cn("bg-surface-subtle px-inset-nested-sm py-inset-nested-sm", bleed && "-mx-inset-nested-sm")
            : cn("bg-surface-subtle px-inset-nested py-inset-nested", bleed && "-mx-inset-nested")),
        className,
      )}
    >
      <dl
        className={cn(
          "grid grid-cols-1 @min-[20rem]:grid-cols-2",
          columns === 3 && "@min-[34rem]:grid-cols-3",
          isCompact ? "gap-x-rel-cluster gap-y-rel-group" : "gap-x-rel-block gap-y-rel-cluster",
          listClassName,
        )}
      >
        {items?.map((item, idx) => (
          <FactItem
            key={item.key ?? (typeof item.label === "string" ? `${item.label}-${idx}` : idx)}
            label={item.label}
            value={item.value}
            hint={item.hint}
            fullWidth={item.fullWidth}
            mono={item.mono}
            tabular={item.tabular}
            tone={item.tone}
          />
        ))}
        {children}
      </dl>
    </div>
  );
}
