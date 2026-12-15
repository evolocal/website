import { cn } from "@/lib/utils";

export const BRAND_LOGO_WIDTH = 662;
export const BRAND_LOGO_HEIGHT = 112;

export const BRAND_LOGO_ASSETS = {
  light: {
    webp: "/images/brand/evolocal-logo-light.webp",
    gif: "/images/brand/evolocal-logo-light.gif",
  },
  dark: {
    webp: "/images/brand/evolocal-logo-dark.webp",
    gif: "/images/brand/evolocal-logo-dark.gif",
  },
} as const;

export interface BrandLogoProps {
  /** Accessible label; leave empty when a parent Link already provides aria-label. */
  alt?: string;
  /** Load eagerly for above-the-fold chrome (default true). */
  eager?: boolean;
  className?: string;
}

export function BrandLogo({ alt = "", eager = true, className }: BrandLogoProps) {
  const decorative = alt === "";
  const loading = eager ? "eager" : "lazy";

  return (
    <span
      className={cn("inline-flex h-6 shrink-0 items-center select-none", className)}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : alt}
      aria-hidden={decorative || undefined}
    >
      <picture className="block h-full w-auto dark:hidden">
        <source srcSet={BRAND_LOGO_ASSETS.light.webp} type="image/webp" />
        <img
          src={BRAND_LOGO_ASSETS.light.gif}
          alt=""
          aria-hidden="true"
          width={BRAND_LOGO_WIDTH}
          height={BRAND_LOGO_HEIGHT}
          loading={loading}
          decoding="async"
          className="block h-full w-auto max-w-none"
        />
      </picture>
      <picture className="hidden h-full w-auto dark:block">
        <source srcSet={BRAND_LOGO_ASSETS.dark.webp} type="image/webp" />
        <img
          src={BRAND_LOGO_ASSETS.dark.gif}
          alt=""
          aria-hidden="true"
          width={BRAND_LOGO_WIDTH}
          height={BRAND_LOGO_HEIGHT}
          loading={loading}
          decoding="async"
          className="block h-full w-auto max-w-none"
        />
      </picture>
    </span>
  );
}
