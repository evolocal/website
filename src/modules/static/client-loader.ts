import type { MouseEvent } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

import type { StaticBenchmarksPayload } from "@/modules/agent-ready/types";

import type { StaticBlogPayload, StaticFeedPayload, StaticToolsPayload } from "./types";

const STATIC_FETCH_TIMEOUT_MS = 15_000;

let toolsPromise: Promise<StaticToolsPayload> | null = null;
let toolsResolved: StaticToolsPayload | null = null;
const blogPromises = new Map<Locale, Promise<StaticBlogPayload>>();
const blogResolved = new Map<Locale, StaticBlogPayload>();
let feedPromise: Promise<StaticFeedPayload> | null = null;
let feedResolved: StaticFeedPayload | null = null;
let benchmarksPromise: Promise<StaticBenchmarksPayload> | null = null;
let benchmarksResolved: StaticBenchmarksPayload | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStaticToolsPayload(value: unknown): value is StaticToolsPayload {
  return (
    isRecord(value) &&
    Array.isArray(value.tools) &&
    (value.facets === undefined || isRecord(value.facets))
  );
}

function isStaticBlogPayload(value: unknown): value is StaticBlogPayload {
  return isRecord(value) && Array.isArray(value.posts);
}

function isStaticFeedPayload(value: unknown): value is StaticFeedPayload {
  return (
    isRecord(value) &&
    Array.isArray(value.items) &&
    (value.facets === undefined || isRecord(value.facets))
  );
}

function isStaticBenchmarksPayload(value: unknown): value is StaticBenchmarksPayload {
  return isRecord(value) && Array.isArray(value.benchmarks);
}

async function fetchJson<T>(
  url: string,
  validate: (value: unknown) => value is T,
  timeoutMs = STATIC_FETCH_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Failed to load static data: ${url} (${response.status})`);
    const data: unknown = await response.json();
    if (!validate(data)) throw new Error(`Invalid static data payload: ${url}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export function resetStaticLoaderCacheForTests(): void {
  toolsPromise = null;
  toolsResolved = null;
  blogPromises.clear();
  blogResolved.clear();
  feedPromise = null;
  feedResolved = null;
  benchmarksPromise = null;
  benchmarksResolved = null;
}

export function peekStaticTools(): StaticToolsPayload | null {
  return toolsResolved;
}

export function peekStaticBlog(locale: Locale = DEFAULT_LOCALE): StaticBlogPayload | null {
  const normalizedLocale: Locale = locale === "zh" ? "zh" : "en";
  return blogResolved.get(normalizedLocale) ?? null;
}

export function peekStaticFeed(): StaticFeedPayload | null {
  return feedResolved;
}

export function peekStaticBenchmarks(): StaticBenchmarksPayload | null {
  return benchmarksResolved;
}

export function loadStaticTools(): Promise<StaticToolsPayload> {
  if (!toolsPromise) {
    const pending = fetchJson("/data/tools.json", isStaticToolsPayload)
      .then((data) => {
        toolsResolved = data;
        return data;
      })
      .catch((error) => {
        if (toolsPromise === pending) toolsPromise = null;
        throw error;
      });
    toolsPromise = pending;
  }
  return toolsPromise;
}

export function loadStaticBlog(locale: Locale = DEFAULT_LOCALE): Promise<StaticBlogPayload> {
  const normalizedLocale: Locale = locale === "zh" ? "zh" : "en";
  const cached = blogPromises.get(normalizedLocale);
  if (cached) return cached;
  const url = normalizedLocale === "zh" ? "/data/blog.zh.json" : "/data/blog.json";
  const pending = fetchJson(url, isStaticBlogPayload)
    .then((data) => {
      blogResolved.set(normalizedLocale, data);
      return data;
    })
    .catch((error) => {
      if (blogPromises.get(normalizedLocale) === pending) {
        blogPromises.delete(normalizedLocale);
      }
      throw error;
    });
  blogPromises.set(normalizedLocale, pending);
  return pending;
}

export function loadStaticFeed(): Promise<StaticFeedPayload> {
  if (!feedPromise) {
    const pending = fetchJson("/data/feed.json", isStaticFeedPayload)
      .then((data) => {
        feedResolved = data;
        return data;
      })
      .catch((error) => {
        if (feedPromise === pending) feedPromise = null;
        throw error;
      });
    feedPromise = pending;
  }
  return feedPromise;
}

export function loadStaticBenchmarks(): Promise<StaticBenchmarksPayload> {
  if (!benchmarksPromise) {
    const pending = fetchJson("/data/benchmarks.json", isStaticBenchmarksPayload)
      .then((data) => {
        benchmarksResolved = data;
        return data;
      })
      .catch((error) => {
        if (benchmarksPromise === pending) benchmarksPromise = null;
        throw error;
      });
    benchmarksPromise = pending;
  }
  return benchmarksPromise;
}

export function searchParamsToRecord(params: URLSearchParams): Record<string, string | undefined> {
  const record: Record<string, string | undefined> = Object.create(null);
  params.forEach((value, key) => {
    if (!Object.hasOwn(record, key)) record[key] = value;
  });
  return record;
}

export function interceptSamePathClick(
  event: MouseEvent<HTMLElement>,
  pathname: string,
  navigate: (href: string, anchor: HTMLAnchorElement) => void,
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
  const target = event.target instanceof Element ? event.target : null;
  const anchor = target?.closest("a");
  if (!anchor || anchor.target === "_blank") return;
  const rawHref = anchor.getAttribute("href");
  if (!rawHref) return;
  const url = new URL(rawHref, window.location.origin);
  if (url.origin !== window.location.origin || url.pathname !== pathname) return;
  event.preventDefault();
  navigate(`${url.pathname}${url.search}${url.hash}`, anchor);
}
