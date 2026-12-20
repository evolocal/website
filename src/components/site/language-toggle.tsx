"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { writeLocalePreference } from "@/lib/i18n/preference";
import { switchLocalePath } from "@/lib/i18n/routing";
import { useMounted } from "@/lib/mounted";
import { asRoute } from "@/lib/routes";

const TOGGLE_CLASS =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-none px-inset-control-compact-x font-mono text-xs leading-none tracking-[0.06em] text-ink-2 no-underline transition-colors duration-150 hover:bg-surface-hover hover:text-ink";

function MountedLanguageLink({ targetLocale }: { targetLocale: "en" | "zh" }) {
  const pathname = usePathname();
  const locale = useLocale();
  const t = getCommonMessages(locale);

  const search = typeof window !== "undefined" ? window.location.search : "";
  const hash = typeof window !== "undefined" ? window.location.hash : "";
  const href = switchLocalePath(pathname || "/", targetLocale, search, hash);

  return (
    <Link
      href={asRoute(href)}
      hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
      onClick={() => writeLocalePreference(targetLocale)}
      aria-label={t.language.ariaLabel}
      className={TOGGLE_CLASS}
    >
      {t.language.shortTarget}
    </Link>
  );
}

export function LanguageToggle({ fallbackHref }: { fallbackHref?: string }) {
  const mounted = useMounted();
  const locale = useLocale();
  const t = getCommonMessages(locale);
  const targetLocale = locale === "zh" ? "en" : "zh";

  if (!mounted) {
    const href = switchLocalePath(fallbackHref ?? "/", targetLocale);
    return (
      <Link
        href={asRoute(href)}
        hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
        onClick={() => writeLocalePreference(targetLocale)}
        aria-label={t.language.ariaLabel}
        className={TOGGLE_CLASS}
      >
        {t.language.shortTarget}
      </Link>
    );
  }

  return <MountedLanguageLink targetLocale={targetLocale} />;
}
