import { ExternalLink, ShieldAlert } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { cn } from "@/lib/utils";
import {
  safeExternalAdvisoryUrl,
  type SecurityAdvisory,
} from "@/modules/community/model-security";

export function ModelSecurityBanner({
  advisory,
  locale = DEFAULT_LOCALE,
  className,
}: {
  advisory: SecurityAdvisory;
  locale?: Locale;
  className?: string;
}) {
  const t = getBenchmarksMessages(locale).security;
  const safeHref = safeExternalAdvisoryUrl(advisory.reference_url);

  return (
    <div
      role="alert"
      data-security-revoked={advisory.id}
      className={cn(
        "border border-red bg-red-tint px-inset-nested-sm py-inset-control-y text-xs text-red",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 font-mono font-semibold text-red">
          <ShieldAlert aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
          <span>{t.revokedHeading}</span>
        </div>
        <span className="border border-red bg-surface px-2 py-1 font-mono text-[11px] leading-none text-red">
          {t.advisoryIdLabel}: {advisory.id}
        </span>
      </div>
      <p className="mt-2 leading-relaxed text-ink">{advisory.summary}</p>
      {safeHref && (
        <p className="mt-2">
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-red underline underline-offset-4 hover:text-ink"
          >
            <span>{t.viewAdvisory}</span>
            <ExternalLink aria-hidden="true" className="size-3" strokeWidth={1.75} />
          </a>
        </p>
      )}
    </div>
  );
}
