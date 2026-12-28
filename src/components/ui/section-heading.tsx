import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface SectionHeadingLayoutProps {
  note?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

interface SectionHeadingTagProps {
  as?: "h1" | "h2";
  compact?: boolean;
}

interface SectionHeadingProps extends SectionHeadingLayoutProps, SectionHeadingTagProps {
  title: ReactNode;
}

export function SectionHeading({
  title,
  note,
  actions,
  as: Heading = "h2",
  compact = false,
  className,
}: SectionHeadingProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-y-rel-tight border-b border-rule-strong pb-rel-tight sm:flex-row sm:items-baseline sm:justify-between sm:gap-rel-cluster",
        className,
      )}
    >
      <Heading
        className={cn(
          "font-display tracking-[-0.02em] text-balance",
          Heading === "h1" && !compact && "text-[28px] leading-[1.2] sm:text-[36px] lg:text-[44px]",
          Heading === "h1" && compact && "text-[26px] leading-tight",
          Heading === "h2" && "text-[22px] leading-7",
        )}
      >
        {title}
      </Heading>
      {(note || actions) && (
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-rel-tight font-mono text-xs leading-5 tracking-[0.08em] text-ink-3 sm:shrink-0">
          {note}
          {actions}
        </div>
      )}
    </div>
  );
}
