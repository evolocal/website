"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type MouseEvent } from "react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { writeLocalePreference } from "@/lib/i18n/preference";
import { switchLocalePath } from "@/lib/i18n/routing";
import { useMounted } from "@/lib/mounted";
import { asRoute } from "@/lib/routes";

const TOGGLE_CLASS =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-none px-inset-control-compact-x font-mono text-xs leading-none tracking-[0.06em] text-ink-2 no-underline transition-colors duration-150 hover:bg-surface-hover hover:text-ink";

export function resolveLiveSwitchLocaleHref(
  fallbackPathname: string,
  targetLocale: Locale,
  loc?: { pathname?: string; search?: string; hash?: string } | null,
): string {
  const source = loc ?? (typeof window !== "undefined" ? window.location : null);
  const currentPathname = source?.pathname || fallbackPathname || "/";
  const search = source?.search ?? "";
  const hash = source?.hash ?? "";
  return switchLocalePath(currentPathname, targetLocale, search, hash);
}

export function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function MountedLanguageLink({ targetLocale }: { targetLocale: Locale }) {
  const pathname = usePathname();
  const router = useRouter();
  const locale = useLocale();
  const t = getCommonMessages(locale);
  const [, setLocationTick] = useState(0);

  const syncHref = useCallback(() => {
    setLocationTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    window.addEventListener("popstate", syncHref);
    window.addEventListener("hashchange", syncHref);
    return () => {
      window.removeEventListener("popstate", syncHref);
      window.removeEventListener("hashchange", syncHref);
    };
  }, [syncHref]);

  const liveHref = resolveLiveSwitchLocaleHref(pathname || "/", targetLocale);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const resolved = resolveLiveSwitchLocaleHref(pathname || "/", targetLocale);
    event.currentTarget.setAttribute("href", resolved);
    if (!isPlainPrimaryClick(event)) {
      return;
    }
    writeLocalePreference(targetLocale);
    event.preventDefault();
    router.push(asRoute(resolved));
  };

  return (
    <Link
      href={asRoute(liveHref)}
      prefetch={false}
      hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
      onMouseEnter={syncHref}
      onFocus={syncHref}
      onClick={handleClick}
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
  const targetLocale: Locale = locale === "zh" ? "en" : "zh";

  if (!mounted) {
    const href = switchLocalePath(fallbackHref ?? "/", targetLocale);
    return (
      <Link
        href={asRoute(href)}
        prefetch={false}
        hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
        onClick={(event) => {
          if (isPlainPrimaryClick(event)) writeLocalePreference(targetLocale);
        }}
        aria-label={t.language.ariaLabel}
        className={TOGGLE_CLASS}
      >
        {t.language.shortTarget}
      </Link>
    );
  }

  return <MountedLanguageLink targetLocale={targetLocale} />;
}
