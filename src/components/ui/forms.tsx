import type { ComponentProps, ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { TextareaScrollWrapper } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export type FormControlSize = "sm" | "md";

const controlClass =
  "w-full border border-rule-strong bg-transparent px-inset-control-compact-x text-ink " +
  "placeholder:text-ink-3 focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-seal " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const CONTROL_SIZE_CLASS: Record<FormControlSize, string> = {
  sm: "h-9 text-sm leading-5",
  md: "h-10 text-[15px] leading-6",
};

export function Input({
  className,
  invalid,
  controlSize = "md",
  ...props
}: ComponentProps<"input"> & { invalid?: boolean; controlSize?: FormControlSize }) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(controlClass, "block", CONTROL_SIZE_CLASS[controlSize], invalid && "border-red", className)}
      {...props}
    />
  );
}

export function Textarea({ className, invalid, ...props }: ComponentProps<"textarea"> & { invalid?: boolean }) {
  return (
    <TextareaScrollWrapper
      aria-invalid={invalid || undefined}
      className={cn(
        controlClass,
        "block py-inset-control-y pe-4 text-[15px] leading-relaxed",
        invalid && "border-red",
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  invalid,
  controlSize = "md",
  children,
  ...props
}: ComponentProps<"select"> & { invalid?: boolean; controlSize?: FormControlSize }) {
  return (
    <span className="relative block">
      <select
        aria-invalid={invalid || undefined}
        className={cn(
          controlClass,
          CONTROL_SIZE_CLASS[controlSize],
          "appearance-none pe-9",
          invalid && "border-red",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 end-3 h-4 w-4 -translate-y-1/2 text-ink-3"
        strokeWidth={1.5}
      />
    </span>
  );
}

export function Checkbox({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      type="checkbox"
      className={cn("h-4 w-4 shrink-0 accent-seal", className)}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("block text-sm leading-6 font-medium text-ink", className)} {...props} />;
}

export function CheckboxField({ className, children, ...props }: ComponentProps<"input"> & { children: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-center gap-rel-tight text-sm leading-6 text-ink", className)}>
      <Checkbox {...props} />
      <span>{children}</span>
    </label>
  );
}

interface FieldMessageProps {
  hint?: ReactNode;
  error?: string | null;
  htmlFor?: string;
}

interface FieldProps extends FieldMessageProps {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Field({ label, hint, error, htmlFor, children, className }: FieldProps) {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor} className="mb-rel-tight">
        {label}
      </Label>
      {children}
      {error ? (
        <p className="mt-rel-atomic text-[13px] leading-5 text-red" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-rel-atomic text-[13px] leading-5 text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}
