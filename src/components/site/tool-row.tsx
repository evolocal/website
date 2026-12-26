import type { ReactNode } from "react";

import { ToolLogo } from "@/components/site/tool-logo";
import { ListRow } from "@/components/ui/list-row";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { getHardwareLabel, PLATFORM_LABELS, type Platform } from "@/modules/content/contracts";
import type { ToolListItem } from "@/modules/content/queries";
import { localizeToolListItem } from "@/modules/i18n/catalog";
import { MAX_QUERY_TOKENS, tokenize } from "@/modules/search/tokenize";

export function hasVisibleToolMatch(
  tool: Pick<ToolListItem, "slug" | "name" | "tagline" | "license">,
  query: string,
  locale: Locale = DEFAULT_LOCALE,
): boolean {
  const queryTokens = [...new Set(tokenize(query))].slice(0, MAX_QUERY_TOKENS);
  if (queryTokens.length === 0) return true;

  const localized = localizeToolListItem(tool, locale);
  const visibleText = `${localized.name} ${localized.tagline}`.normalize("NFKC").toLowerCase();
  const visibleTokens = tokenize(visibleText);

  return queryTokens.some(
    (token) =>
      (token.length === 1 && visibleText.includes(token)) ||
      visibleTokens.some((word) => word.startsWith(token)),
  );
}

export function shortLicense(license: string): string {
  return license.split(/[（(;；]/)[0]?.trim() || license;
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
      <>
        <span className="block @md:hidden">
          {license} · {hardware}
        </span>
        <span className="hidden text-pretty @md:block @md:leading-6">{license}</span>
        <span className="hidden @md:mt-rel-atomic @md:block @md:leading-5">{hardware}</span>
      </>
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
  matchHint,
}: {
  tool: ToolListItem;
  compact?: boolean;
  locale?: Locale;
  matchHint?: string;
}) {
  const localized = localizeToolListItem(tool, locale);
  return (
    <ListRow
      href={localizePath(`/tools/${tool.slug}`, locale)}
      title={localized.name}
      size={compact ? "sm" : "md"}
      media={<ToolLogo slug={tool.slug} name={localized.name} size={compact ? "sm" : "md"} />}
      folio={<ToolFolio tool={localized} mode={compact ? "short" : "full"} locale={locale} />}
    >
      {localized.tagline}
      {matchHint && (
        <span className="mt-rel-atomic block font-mono text-xs leading-5 text-ink-3">
          {matchHint}
        </span>
      )}
    </ListRow>
  );
}
