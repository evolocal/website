"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore, type MouseEvent, type PointerEvent } from "react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { writeLocalePreference } from "@/lib/i18n/preference";
import { switchLocalePath } from "@/lib/i18n/routing";
import { useMounted } from "@/lib/mounted";
import { asRoute } from "@/lib/routes";

const TOGGLE_CLASS =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-none px-inset-control-compact-x font-mono text-xs leading-none tracking-[0.06em] text-ink-2 no-underline transition-colors duration-150 hover:bg-surface-hover hover:text-ink";

const LOCATION_DELIMITER = "\0";
const locationListeners = new Set<() => void>();

export interface LocaleSwitchClickInput {
  renderedHref: string;
  liveHref: string;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

export type LocaleSwitchAction =
  | { kind: "navigate"; href: string }
  | { kind: "sync-anchor"; href: string }
  | { kind: "passthrough"; href: string };

function readLocationSnapshot(): string {
  if (typeof window === "undefined") {
    return LOCATION_DELIMITER;
  }
  return `${window.location.search ?? ""}${LOCATION_DELIMITER}${window.location.hash ?? ""}`;
}

function subscribeLocationSnapshot(onStoreChange: () => void): () => void {
  locationListeners.add(onStoreChange);
  if (typeof window === "undefined") {
    return () => {
      locationListeners.delete(onStoreChange);
    };
  }
  window.addEventListener("popstate", onStoreChange);
  window.addEventListener("hashchange", onStoreChange);
  return () => {
    locationListeners.delete(onStoreChange);
    window.removeEventListener("popstate", onStoreChange);
    window.removeEventListener("hashchange", onStoreChange);
  };
}

function notifyLocationListeners(): void {
  for (const listener of locationListeners) {
    listener();
  }
}

export function buildLocaleSwitchHref(
  pathname: string | null | undefined,
  search: string,
  hash: string,
  targetLocale: Locale,
): string {
  const cleanSearch = search === "?" ? "" : search;
  const cleanHash = hash === "#" ? "" : hash;
  return switchLocalePath(pathname || "/", targetLocale, cleanSearch, cleanHash);
}

export function resolveLiveSwitchLocaleHref(
  fallbackPathname: string,
  targetLocale: Locale,
  loc?: { pathname?: string; search?: string; hash?: string } | null,
): string {
  const source = loc ?? (typeof window !== "undefined" ? window.location : null);
  const currentPathname = source?.pathname || fallbackPathname || "/";
  return buildLocaleSwitchHref(
    currentPathname,
    source?.search ?? "",
    source?.hash ?? "",
    targetLocale,
  );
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

export function resolveLocaleSwitchAction(input: LocaleSwitchClickInput): LocaleSwitchAction {
  const isModified =
    input.metaKey || input.ctrlKey || input.shiftKey || input.altKey || input.button !== 0;
  if (isModified) {
    return {
      kind: input.liveHref !== input.renderedHref ? "sync-anchor" : "passthrough",
      href: input.liveHref,
    };
  }
  if (!input.defaultPrevented && input.liveHref !== input.renderedHref) {
    return { kind: "navigate", href: input.liveHref };
  }
  return { kind: "passthrough", href: input.liveHref };
}

function MountedLanguageLink({ targetLocale }: { targetLocale: Locale }) {
  const pathname = usePathname();
  const router = useRouter();
  const locale = useLocale();
  const t = getCommonMessages(locale);
  const snapshot = useSyncExternalStore(
    subscribeLocationSnapshot,
    readLocationSnapshot,
    readLocationSnapshot,
  );
  const delimiterIndex = snapshot.indexOf(LOCATION_DELIMITER);
  const search = delimiterIndex >= 0 ? snapshot.slice(0, delimiterIndex) : "";
  const hash = delimiterIndex >= 0 ? snapshot.slice(delimiterIndex + 1) : "";

  const href = buildLocaleSwitchHref(pathname, search, hash, targetLocale);

  const computeLiveHref = () => {
    const activePathname =
      pathname || (typeof window !== "undefined" ? window.location.pathname : "/");
    const liveSearch = typeof window !== "undefined" ? (window.location.search ?? "") : "";
    const liveHash = typeof window !== "undefined" ? (window.location.hash ?? "") : "";
    return buildLocaleSwitchHref(activePathname, liveSearch, liveHash, targetLocale);
  };

  const handlePointerDown = (event: PointerEvent<HTMLAnchorElement>) => {
    const liveHref = computeLiveHref();
    if (liveHref !== href) {
      event.currentTarget.setAttribute("href", liveHref);
      notifyLocationListeners();
    }
  };

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (isPlainPrimaryClick(event)) {
      writeLocalePreference(targetLocale);
    }
    if (typeof window === "undefined") return;
    const liveHref = computeLiveHref();
    const action = resolveLocaleSwitchAction({
      renderedHref: href,
      liveHref,
      button: event.button,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      defaultPrevented: event.defaultPrevented,
    });
    if (action.kind === "sync-anchor") {
      event.currentTarget.setAttribute("href", action.href);
      notifyLocationListeners();
      return;
    }
    if (action.kind === "navigate") {
      event.preventDefault();
      notifyLocationListeners();
      router.push(asRoute(action.href));
    }
  };

  return (
    <Link
      href={asRoute(href)}
      prefetch={false}
      hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
      onMouseEnter={notifyLocationListeners}
      onFocus={notifyLocationListeners}
      onPointerDown={handlePointerDown}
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
