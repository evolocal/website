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

export function isModifiedLinkEvent(event: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}

export function withModifiedLocaleOverride(href: string, targetLocale: Locale): string {
  if (targetLocale !== "en") return href;
  const hashIndex = href.indexOf("#");
  const beforeHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const hashPart = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const queryIndex = beforeHash.indexOf("?");
  const pathname = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  const params = new URLSearchParams(queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : "");
  for (const key of [...params.keys()]) {
    if (key.toLowerCase() === "lang") {
      params.delete(key);
    }
  }
  params.set("lang", "en");
  return `${pathname}?${params.toString()}${hashPart}`;
}

export function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && !isModifiedLinkEvent(event);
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
    const nextHref = isModifiedLinkEvent(event)
      ? withModifiedLocaleOverride(liveHref, targetLocale)
      : liveHref;
    event.currentTarget.setAttribute("href", nextHref);
    if (liveHref !== href) {
      notifyLocationListeners();
    }
  };

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const liveHref = typeof window === "undefined" ? href : computeLiveHref();
    if (!isPlainPrimaryClick(event)) {
      if (isModifiedLinkEvent(event)) {
        event.currentTarget.setAttribute("href", withModifiedLocaleOverride(liveHref, targetLocale));
        if (liveHref !== href) {
          notifyLocationListeners();
        }
      }
      return;
    }
    writeLocalePreference(targetLocale);
    event.currentTarget.setAttribute("href", liveHref);
    if (typeof window === "undefined") return;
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
        onPointerDown={(event) => {
          event.currentTarget.setAttribute(
            "href",
            isModifiedLinkEvent(event) ? withModifiedLocaleOverride(href, targetLocale) : href,
          );
        }}
        onClick={(event) => {
          if (isPlainPrimaryClick(event)) {
            writeLocalePreference(targetLocale);
            event.currentTarget.setAttribute("href", href);
          } else if (isModifiedLinkEvent(event)) {
            event.currentTarget.setAttribute(
              "href",
              withModifiedLocaleOverride(href, targetLocale),
            );
          }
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
