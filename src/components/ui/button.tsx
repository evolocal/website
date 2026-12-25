import Link from "next/link";
import type { Route } from "next";
import type { UrlObject } from "node:url";
import type { ComponentProps } from "react";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";
import { createVariants, type VariantProps } from "@/lib/variants";

const buttonVariants = createVariants(
  "inline-flex cursor-pointer items-center justify-center gap-rel-tight whitespace-nowrap font-mono text-[13px] leading-none tracking-[0.08em] uppercase transition-colors duration-100 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        solid: "bg-ink text-paper hover:bg-transparent hover:text-ink hover:outline hover:outline-ink",
        outline:
          "border border-ink text-ink hover:bg-ink hover:text-paper disabled:hover:bg-transparent disabled:hover:text-ink",
        ghost: "text-ink hover:bg-seal-tint hover:text-seal",
        danger: "border border-red text-red hover:bg-red hover:text-paper",
      },
      size: {
        sm: "h-8 px-inset-control-compact-x",
        md: "h-10 px-inset-control-x",
        lg: "h-11 px-5",
      },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export type ButtonAppearance = VariantProps<typeof buttonVariants>;

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ButtonAppearance & ComponentProps<"button">) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

type ButtonLinkProps = ButtonAppearance &
  Omit<ComponentProps<typeof Link>, "href"> & { href: Route | UrlObject };

export function ButtonLink({ className, variant, size, ...props }: ButtonLinkProps) {
  return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export function ButtonAnchor({
  className,
  variant,
  size,
  locale = DEFAULT_LOCALE,
  children,
  ...props
}: ButtonAppearance & ComponentProps<"a"> & { locale?: Locale }) {
  return (
    <a
      target="_blank"
      rel="noopener noreferrer"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {children}
      <span className="sr-only">{getCommonMessages(locale).markdown.opensInNewTab}</span>
    </a>
  );
}
