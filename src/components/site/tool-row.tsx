import type { ReactNode } from "react";

import { ToolLogo } from "@/components/site/tool-logo";
import { ListRow } from "@/components/ui/list-row";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { getHardwareLabel, PLATFORM_LABELS, type Platform } from "@/modules/content/contracts";
import type { ToolListItem } from "@/modules/content/queries";
import { localizeToolListItem } from "@/modules/i18n/catalog";

export function shortLicense(license: string): string {
  return license.split(/[（(]/)[0]?.trim() || license;
}

export function platformSummary(
  platforms: readonly Platform[],
  limit = 3,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const labels = platforms.map((platform) => PLATFORM_LABELS[platform]);
  if (labels.length <= Math.max(limit, 1)) return labels.join("/");
  const listed = labels.slice(0, limit).join("/");
  const t = getContentMessages(locale).toolRow;
  return listed ? t.platformsMore(listed, labels.length) : t.platformsCount(labels.length);
}

export function ToolFolio({
  tool,
  mode = "full",
  locale = DEFAULT_LOCALE,
}: {
  tool: ToolListItem;
  mode?: "full" | "short";
  locale?: Locale;
}): ReactNode {
  const localized = localizeToolListItem(tool, locale);
  const license = shortLicense(localized.license);
  const hardware = getHardwareLabel(tool.hardware, locale);

  if (mode === "short") {
    return (
      <span className="block">
        {license} · {hardware}
      </span>
    );
  }
  return (
    <>
      <span className="block @md:hidden">
        {license} · {hardware}
      </span>
      <span className="hidden text-pretty @md:block">{license}</span>
      <span className="hidden text-pretty @md:block">{platformSummary(tool.platforms, 3, locale)}</span>
      <span className="hidden @md:block">{hardware}</span>
    </>
  );
}

export function ToolRow({
  tool,
  compact = false,
  locale = DEFAULT_LOCALE,
}: {
  tool: ToolListItem;
  compact?: boolean;
  locale?: Locale;
}) {
  const localized = localizeToolListItem(tool, locale);
  return (
    <ListRow
      href={localizePath(`/tools/${tool.slug}`, locale)}
      title={tool.name}
      size={compact ? "sm" : "md"}
      media={<ToolLogo slug={tool.slug} name={tool.name} size={compact ? "sm" : "md"} />}
      folio={<ToolFolio tool={localized} mode={compact ? "short" : "full"} locale={locale} />}
    >
      {localized.tagline}
    </ListRow>
  );
}
