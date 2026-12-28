import { Fragment, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { createVariants, type VariantProps } from "@/lib/variants";

const tagVariants = createVariants(
  "inline-flex items-center gap-rel-atomic font-mono text-xs leading-5 tracking-[0.08em] whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "text-ink-3",
        seal: "text-seal",
        amber: "text-amber",
        red: "text-red",
        solid: "bg-ink px-inset-micro-x text-paper",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export type TagTone = NonNullable<VariantProps<typeof tagVariants>["tone"]>;

export function Tag({ className, tone, ...props }: ComponentProps<"span"> & VariantProps<typeof tagVariants>) {
  return <span className={cn(tagVariants({ tone }), className)} {...props} />;
}

export interface TagListItem {
  key?: string;
  label: string;
  tone?: TagTone;
}

interface TagListDisplayProps {
  max?: number;
  tone?: TagTone;
  variant?: "subtle" | "plain";
}

interface TagListLayoutProps {
  separator?: ReactNode;
  className?: string;
  tagClassName?: string;
}

export interface TagListProps extends TagListDisplayProps, TagListLayoutProps {
  items: readonly (string | TagListItem)[];
}

export function TagList({
  items,
  max = 3,
  tone = "neutral",
  variant = "subtle",
  separator,
  className,
  tagClassName,
}: TagListProps) {
  if (items.length === 0) return null;

  const normalized: TagListItem[] = items.map((item) =>
    typeof item === "string" ? { label: item } : item,
  );
  const safeMax = Math.max(0, Math.floor(max));
  const visible = normalized.slice(0, safeMax);
  const hidden = normalized.slice(safeMax);
  const hiddenSummary = hidden.map((item) => item.label).join(", ");
  const subtleSurface = variant === "subtle";

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-rel-tight gap-y-rel-atomic", className)}>
      {visible.map((item, idx) => {
        const resolvedTone = item.tone ?? tone;
        return (
          <Fragment key={item.key ?? `${item.label}-${idx}`}>
            {separator && idx > 0 && (
              <span aria-hidden="true" className="font-mono text-xs text-ink-3">
                {separator}
              </span>
            )}
            <Tag
              tone={resolvedTone}
              className={cn(
                subtleSurface && resolvedTone !== "solid" && "bg-surface-subtle px-inset-micro-x",
                tagClassName,
              )}
            >
              {item.label}
            </Tag>
          </Fragment>
        );
      })}
      {hidden.length > 0 && (
        <>
          {separator && visible.length > 0 && (
            <span aria-hidden="true" className="font-mono text-xs text-ink-3">
              {separator}
            </span>
          )}
          <Tag
            tone="neutral"
            tabIndex={0}
            title={hiddenSummary}
            aria-label={`+${hidden.length}: ${hiddenSummary}`}
            className={cn(
              "cursor-default tabular-nums",
              subtleSurface && "bg-surface-subtle px-inset-micro-x",
              tagClassName,
            )}
          >
            +{hidden.length}
          </Tag>
        </>
      )}
    </span>
  );
}
