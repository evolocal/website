import Link from "next/link";
import type { Route } from "next";
import type { UrlObject } from "node:url";
import type { ComponentProps } from "react";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";
import { createVariants, type VariantProps } from "@/lib/variants";

const iconButtonVariants = createVariants(
  "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-none transition-colors duration-100 " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        ghost: "text-ink-2 hover:bg-surface-hover hover:text-ink",
        outline:
          "border border-rule-strong bg-transparent text-ink-2 hover:border-ink hover:bg-surface-hover hover:text-ink",
        danger: "border border-red/50 text-red hover:border-red hover:bg-red hover:text-paper",
      },
      size: {
        sm: "h-8 w-8",
        md: "h-9 w-9",
      },
    },
    defaultVariants: { variant: "ghost", size: "sm" },
  },
);

export type IconButtonAppearance = VariantProps<typeof iconButtonVariants>;

export interface IconButtonProps
  extends IconButtonAppearance,
    Omit<ComponentProps<"button">, "aria-label"> {
  label: string;
}

export function IconButton({
  label,
  title,
  className,
  variant,
  size,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export type IconButtonLinkProps = IconButtonAppearance &
  Omit<ComponentProps<typeof Link>, "href" | "aria-label"> & {
    href: Route | UrlObject;
    label: string;
  };

export function IconButtonLink({
  label,
  title,
  className,
  variant,
  size,
  ...props
}: IconButtonLinkProps) {
  return (
    <Link
      aria-label={label}
      title={title ?? label}
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export interface IconButtonAnchorProps
  extends IconButtonAppearance,
    Omit<ComponentProps<"a">, "aria-label"> {
  label: string;
  locale?: Locale;
}

export function IconButtonAnchor({
  label,
  title,
  locale = DEFAULT_LOCALE,
  className,
  variant,
  size,
  children,
  ...props
}: IconButtonAnchorProps) {
  return (
    <a
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={title ?? label}
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    >
      {children}
      <span className="sr-only">{getCommonMessages(locale).markdown.opensInNewTab}</span>
    </a>
  );
}
