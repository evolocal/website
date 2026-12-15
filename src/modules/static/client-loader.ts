import type { MouseEvent } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

import type { StaticBlogPayload, StaticFeedPayload, StaticToolsPayload } from "./types";

let toolsPromise: Promise<StaticToolsPayload> | null = null;
const blogPromises: Partial<Record<Locale, Promise<StaticBlogPayload>>> = {};
let feedPromise: Promise<StaticFeedPayload> | null = null;

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load static data: ${url} (${response.status})`);
  return (await response.json()) as T;
}

export function loadStaticTools(): Promise<StaticToolsPayload> {
  toolsPromise ??= fetchJson<StaticToolsPayload>("/data/tools.json").catch((error) => {
    toolsPromise = null;
    throw error;
  });
  return toolsPromise;
}

export function loadStaticBlog(locale: Locale = DEFAULT_LOCALE): Promise<StaticBlogPayload> {
  const url = locale === "zh" ? "/data/blog.zh.json" : "/data/blog.json";
  blogPromises[locale] ??= fetchJson<StaticBlogPayload>(url).catch((error) => {
    delete blogPromises[locale];
    throw error;
  });
  return blogPromises[locale]!;
}

export function loadStaticFeed(): Promise<StaticFeedPayload> {
  feedPromise ??= fetchJson<StaticFeedPayload>("/data/feed.json").catch((error) => {
    feedPromise = null;
    throw error;
  });
  return feedPromise;
}

export function searchParamsToRecord(params: URLSearchParams): Record<string, string | undefined> {
  const record: Record<string, string | undefined> = {};
  params.forEach((value, key) => {
    if (record[key] === undefined) record[key] = value;
  });
  return record;
}

export function interceptSamePathClick(
  event: MouseEvent<HTMLElement>,
  pathname: string,
  navigate: (href: string) => void,
): void {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  const target = event.target as HTMLElement | null;
  const anchor = target?.closest("a");
  if (!anchor || anchor.target === "_blank") return;
  const rawHref = anchor.getAttribute("href");
  if (!rawHref) return;
  const url = new URL(rawHref, window.location.origin);
  if (url.origin !== window.location.origin || url.pathname !== pathname) return;
  event.preventDefault();
  navigate(`${url.pathname}${url.search}`);
}
