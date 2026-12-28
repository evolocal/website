"use client";

import { ChevronDown, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

type StatusDotNeutralTone = "ink" | "muted";
type StatusDotSignalTone = "seal" | "amber" | "red";
export type StatusDotTone = StatusDotNeutralTone | StatusDotSignalTone;

const DOT_TONE_CLASS: Record<StatusDotTone, string> = {
  ink: "bg-ink",
  muted: "bg-ink-3/60",
  seal: "bg-seal",
  amber: "bg-amber",
  red: "bg-red",
};

export interface StatusOption<T extends string = string> {
  value: T;
  label: string;
  tone?: StatusDotTone;
  dotClassName?: string;
  disabled?: boolean;
}

interface StatusSelectFieldProps {
  id?: string;
  name?: string;
  disabled?: boolean;
}

interface StatusSelectDisplayProps {
  pending?: boolean;
  controlSize?: "sm" | "md";
  className?: string;
}

interface StatusSelectClassProps {
  selectClassName?: string;
}

export interface StatusSelectProps<T extends string = string>
  extends StatusSelectFieldProps,
    StatusSelectDisplayProps,
    StatusSelectClassProps {
  value: T;
  options: readonly StatusOption<T>[];
  onChange: (nextValue: T) => void;
  "aria-label": string;
}

export function StatusSelect<T extends string = string>({
  value,
  options,
  onChange,
  "aria-label": ariaLabel,
  id,
  name,
  disabled = false,
  pending = false,
  controlSize = "sm",
  className,
  selectClassName,
}: StatusSelectProps<T>) {
  const activeOption = options.find((opt) => opt.value === value);
  const dotClass =
    activeOption?.dotClassName ?? DOT_TONE_CLASS[activeOption?.tone ?? "muted"];
  const isDisabled = disabled || pending;

  return (
    <span className={cn("relative inline-flex items-center", className)}>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute start-3 top-1/2 h-[7px] w-[7px] -translate-y-1/2 rounded-full",
          dotClass,
          isDisabled && "opacity-50",
        )}
      />
      <select
        id={id}
        name={name}
        value={value}
        disabled={isDisabled}
        aria-label={ariaLabel}
        aria-busy={pending || undefined}
        onChange={(event) => {
          const matched = options.find((opt) => opt.value === event.target.value);
          if (matched && matched.value !== value) {
            onChange(matched.value);
          }
        }}
        className={cn(
          "w-full cursor-pointer appearance-none rounded-none border border-rule-strong bg-transparent ps-7 pe-8 font-mono text-xs leading-none tracking-[0.04em] text-ink transition-colors duration-150 " +
            "hover:border-ink focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-seal disabled:cursor-not-allowed disabled:opacity-50",
          controlSize === "sm" ? "h-8" : "h-9",
          selectClassName,
        )}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      {pending ? (
        <Loader2
          aria-hidden="true"
          className="pointer-events-none absolute end-2 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-ink-3"
          strokeWidth={1.5}
        />
      ) : (
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute end-2 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
          strokeWidth={1.5}
        />
      )}
    </span>
  );
}
