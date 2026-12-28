import Link from "next/link";
import type { ReactNode } from "react";

import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";

const LINK_FOCUS = "rounded-none focus-visible:outline-offset-4";

interface ListRowMediaProps {
  folio?: ReactNode;
  leading?: ReactNode;
  media?: ReactNode;
}

interface ListRowLayoutProps {
  children?: ReactNode;
  size?: "md" | "sm";
  wrap?: boolean;
}

export interface ListRowProps extends ListRowMediaProps, ListRowLayoutProps {
  href: string;
  title: ReactNode;
  className?: string;
}

export function ListRow({
  href,
  title,
  folio,
  children,
  leading,
  media,
  size = "md",
  wrap = false,
  className,
}: ListRowProps) {
  const compact = size === "sm";
  const hasFolio = folio !== undefined;
  const content = (
    <div
      className={cn(
        "min-w-0 flex-1",
        media && hasFolio && "@md:pe-rel-cluster",
        media && !children && "self-center",
      )}
    >
      <div className="flex items-baseline gap-rel-group">
        {leading}
        <Link
          href={asRoute(href)}
          className={cn(
            "min-w-0 text-ink transition-colors group-hover:text-seal group-hover:underline after:absolute after:inset-0 after:content-['']",
            compact ? "text-[15px] leading-6" : "text-base leading-6",
            wrap ? "text-balance" : "truncate",
            LINK_FOCUS,
          )}
        >
          {title}
        </Link>
      </div>
      {children && (
        <p className={cn("mt-rel-atomic max-w-[64ch] text-pretty text-ink-2", compact ? "text-[13px] leading-5" : "text-sm leading-relaxed")}>
          {children}
        </p>
      )}
    </div>
  );

  return (
    <li className={cn("group relative @container border-b border-rule", compact ? "py-inset-row-compact-y" : "py-inset-row-y", className)}>
      <div
        className={cn(
          "grid gap-y-rel-atomic @md:h-full",
          media
            ? hasFolio
              ? "grid-cols-[auto_minmax(0,1fr)] @md:grid-cols-[auto_minmax(0,1fr)_auto]"
              : "grid-cols-[auto_minmax(0,1fr)]"
            : "grid-cols-1 @md:grid-cols-[minmax(0,1fr)_auto] @md:gap-x-rel-cluster",
        )}
      >
        {media && (
          <div
            aria-hidden="true"
            className={cn(
              "shrink-0",
              children ? "mt-rel-atomic me-rel-cluster self-start" : "me-rel-group self-center",
            )}
          >
            {media}
          </div>
        )}
        {content}
        {hasFolio && (
          <span
            className={cn(
              "min-w-0 font-mono text-ink-3 @md:border-s @md:border-rule @md:ps-inset-nested",
              media && "col-start-2 @md:col-start-3 @md:row-start-1",
              compact
                ? "text-xs leading-5 @md:w-44 @md:whitespace-normal"
                : "text-[13px] leading-6 @md:w-64 @md:whitespace-normal",
            )}
          >
            {folio}
          </span>
        )}
      </div>
    </li>
  );
}
