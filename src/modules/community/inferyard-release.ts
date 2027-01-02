import { createLogger, serializeError, type SerializedError } from "@/lib/logger";
import {
  INFERYARD_GITHUB_RELEASE_API_URL,
  INFERYARD_RELEASE_MANIFEST_URL,
  INFERYARD_REPO_URL,
} from "@/lib/site";

export { INFERYARD_GITHUB_RELEASE_API_URL, INFERYARD_RELEASE_MANIFEST_URL };

export const STUDIO_PLATFORMS = ["macos", "windows", "linux"] as const;
export type StudioPlatform = (typeof STUDIO_PLATFORMS)[number];

export const STUDIO_PLATFORM_LABELS: Record<StudioPlatform, string> = {
  macos: "macOS (Apple Silicon)",
  windows: "Windows (x64)",
  linux: "Linux (x64)",
};

export interface StudioAssetDownload {
  platform: StudioPlatform;
  assetName: string;
  url: string;
  fallbackUrl: string;
  size: number | null;
}

export interface InferYardReleaseInfo {
  version: string;
  tagName: string;
  releaseUrl: string;
  assets: Partial<Record<StudioPlatform, StudioAssetDownload>>;
}

interface InferYardReleaseSourceOptions {
  manifestUrl?: string | null;
  githubApiUrl?: string | null;
  fetchImpl?: typeof fetch;
}

export interface FetchInferYardReleaseOptions extends InferYardReleaseSourceOptions {
  timeoutMs?: number;
  bypassCache?: boolean;
}

const RELEASE_TAG_RE = /^v?(\d+\.\d+\.\d+)$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const MOBILE_OR_UNSUPPORTED_RE =
  /iphone|ipad|ipod|android|windows phone|iemobile|blackberry|bb10|webos|cros/i;
const ARM_ARCH_RE = /(?:^|[^a-z0-9])(?:aarch64|arm64|armv[678]\w*|winarm64)(?:$|[^a-z0-9])/i;
const MACOS_RE = /(?:^|[^a-z])(?:mac(?:intosh|os|intel|arm64|ppc|68k)?|darwin)(?:$|[^a-z])/i;
const WINDOWS_RE = /(?:^|[^a-z])win(?:dows|32|64|nt)?(?:$|[^a-z])/i;
const LINUX_RE = /(?:^|[^a-z])linux(?:$|[^a-z])/i;
const DEFAULT_TIMEOUT_MS = 8000;
const logger = createLogger("community:inferyard-release");

interface InFlightReleaseEntry {
  promise: Promise<InferYardReleaseInfo | null>;
  controller: AbortController;
  attemptTimeoutMs: number;
  waiters: number;
}

const resolvedCache = new Map<string, InferYardReleaseInfo>();
const unavailableCache = new Set<string>();
const inFlightCache = new Map<string, InFlightReleaseEntry>();
const activeInFlightEntries = new Set<InFlightReleaseEntry>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function parseSafeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || CONTROL_CHAR_RE.test(value)) return null;
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    return null;
  }
  return parsed.href;
}

function parseNonNegativeSize(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function normalizeEndpointUrl(url: string | null | undefined, fallback: string): string | null {
  const trimmed = (url ?? fallback).trim();
  if (!trimmed || trimmed === "off" || trimmed === "disabled") {
    return null;
  }
  return trimmed;
}

function makeCacheKey(manifestUrl: string | null, githubApiUrl: string | null): string {
  return `${manifestUrl ?? ""}|${githubApiUrl ?? ""}`;
}

export function resolveInferYardManifestUrl(
  explicitUrl = process.env.NEXT_PUBLIC_INFERYARD_RELEASE_MANIFEST_URL,
): string | null {
  return normalizeEndpointUrl(explicitUrl, INFERYARD_RELEASE_MANIFEST_URL);
}

export function parseInferYardReleaseManifest(raw: unknown): InferYardReleaseInfo | null {
  const doc = asRecord(raw);
  if (!doc) return null;
  if (doc.draft === true || doc.prerelease === true) return null;

  const tagName = asNonEmptyString(doc.tag_name);
  const tagMatch = RELEASE_TAG_RE.exec(tagName);
  const version = tagMatch?.[1];
  if (!version) return null;

  if (!Array.isArray(doc.assets)) return null;

  const expectedAssets = new Map<string, StudioPlatform>([
    [`inferyard-studio-v${version}-darwin-arm64.dmg`, "macos"],
    [`inferyard-studio-v${version}-windows-amd64.exe`, "windows"],
    [`inferyard-studio-v${version}-linux-amd64.tar.gz`, "linux"],
  ]);

  const encodedTag = encodeURIComponent(tagName);
  const assets: Partial<Record<StudioPlatform, StudioAssetDownload>> = {};

  for (const rawAsset of doc.assets) {
    const item = asRecord(rawAsset);
    if (!item) continue;

    const assetName = asNonEmptyString(item.name);
    const platform = expectedAssets.get(assetName);
    if (!platform || assets[platform]) continue;

    const url = parseSafeHttpsUrl(item.browser_download_url);
    if (!url) continue;

    const synthesizedFallback = `${INFERYARD_REPO_URL}/releases/download/${encodedTag}/${encodeURIComponent(assetName)}`;
    const fallbackUrl = parseSafeHttpsUrl(item.fallback_download_url) ?? synthesizedFallback;

    assets[platform] = {
      platform,
      assetName,
      url,
      fallbackUrl,
      size: parseNonNegativeSize(item.size),
    };
  }

  if (Object.keys(assets).length === 0) return null;

  const releaseUrl =
    parseSafeHttpsUrl(doc.html_url) ?? `${INFERYARD_REPO_URL}/releases/tag/${encodedTag}`;

  return {
    version,
    tagName,
    releaseUrl,
    assets,
  };
}

export function detectStudioPlatform(userAgent: string, platform = ""): StudioPlatform | null {
  const combined = `${platform} ${userAgent}`.trim();
  if (!combined || MOBILE_OR_UNSUPPORTED_RE.test(combined)) {
    return null;
  }
  if (MACOS_RE.test(combined)) return "macos";
  if (WINDOWS_RE.test(combined)) return ARM_ARCH_RE.test(combined) ? null : "windows";
  if (LINUX_RE.test(combined)) return ARM_ARCH_RE.test(combined) ? null : "linux";
  return null;
}

export function resetInferYardReleaseCache(): void {
  resolvedCache.clear();
  unavailableCache.clear();
  for (const entry of activeInFlightEntries) {
    entry.controller.abort();
  }
  activeInFlightEntries.clear();
  inFlightCache.clear();
}

export function isInferYardReleaseUnavailable(options?: {
  manifestUrl?: string | null;
  githubApiUrl?: string | null;
}): boolean {
  const manifestUrl =
    options && "manifestUrl" in options
      ? normalizeEndpointUrl(options.manifestUrl, "")
      : resolveInferYardManifestUrl();
  const githubApiUrl =
    options && "githubApiUrl" in options
      ? normalizeEndpointUrl(options.githubApiUrl, "")
      : INFERYARD_GITHUB_RELEASE_API_URL;
  return unavailableCache.has(makeCacheKey(manifestUrl, githubApiUrl));
}

export function getCachedInferYardRelease(options?: {
  manifestUrl?: string | null;
  githubApiUrl?: string | null;
}): InferYardReleaseInfo | null {
  const manifestUrl =
    options && "manifestUrl" in options
      ? normalizeEndpointUrl(options.manifestUrl, "")
      : resolveInferYardManifestUrl();
  const githubApiUrl =
    options && "githubApiUrl" in options
      ? normalizeEndpointUrl(options.githubApiUrl, "")
      : INFERYARD_GITHUB_RELEASE_API_URL;
  return resolvedCache.get(makeCacheKey(manifestUrl, githubApiUrl)) ?? null;
}

interface ReleaseFetchResult {
  info: InferYardReleaseInfo | null;
  status?: number;
  error?: SerializedError | string;
}

async function fetchReleaseFromUrl(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<ReleaseFetchResult> {
  if (externalSignal?.aborted) {
    return { info: null, error: "aborted" };
  }
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  let status: number | undefined;
  try {
    const res = await fetchFn(url, {
      mode: "cors",
      credentials: "omit",
      signal: controller.signal,
    });
    status = res.status;
    if (!res.ok) {
      logger.warn("inferyard_release_fetch_failed", {
        url,
        status,
        elapsed_ms: Date.now() - startedAt,
        error: `HTTP ${status}`,
      });
      return { info: null, status, error: `HTTP ${status}` };
    }
    const info = parseInferYardReleaseManifest(await res.json());
    if (!info) {
      logger.warn("inferyard_release_fetch_failed", {
        url,
        status,
        elapsed_ms: Date.now() - startedAt,
        error: "invalid_manifest",
      });
      return { info: null, status, error: "invalid_manifest" };
    }
    return { info, status };
  } catch (error) {
    const serialized = serializeError(error);
    logger.warn("inferyard_release_fetch_failed", {
      url,
      status,
      elapsed_ms: Date.now() - startedAt,
      error: serialized,
    });
    return { info: null, status, error: serialized };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export async function fetchInferYardReleaseBrowser(
  options?: FetchInferYardReleaseOptions,
): Promise<InferYardReleaseInfo | null> {
  const manifestUrl =
    options && "manifestUrl" in options
      ? normalizeEndpointUrl(options.manifestUrl, "")
      : resolveInferYardManifestUrl();
  const githubApiUrl =
    options && "githubApiUrl" in options
      ? normalizeEndpointUrl(options.githubApiUrl, "")
      : INFERYARD_GITHUB_RELEASE_API_URL;

  if (!manifestUrl && !githubApiUrl) {
    return null;
  }

  const useCache = !options?.bypassCache;
  const cacheKey = makeCacheKey(manifestUrl, githubApiUrl);

  if (useCache) {
    const cached = resolvedCache.get(cacheKey);
    if (cached) return cached;
  }

  const callerTimeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(callerTimeoutMs) || callerTimeoutMs <= 0) {
    return null;
  }

  const fetchFn = options?.fetchImpl ?? fetch;

  const runFetch = (attemptTimeoutMs: number, signal?: AbortSignal) => {
    const startedAt = Date.now();
    return (async (): Promise<InferYardReleaseInfo | null> => {
      let primaryResult: ReleaseFetchResult | null = null;
      if (manifestUrl) {
        primaryResult = await fetchReleaseFromUrl(manifestUrl, fetchFn, attemptTimeoutMs, signal);
        if (primaryResult.info) {
          if (useCache) {
            unavailableCache.delete(cacheKey);
            resolvedCache.set(cacheKey, primaryResult.info);
          }
          return primaryResult.info;
        }
      }
      if (signal?.aborted) return null;
      if (githubApiUrl && githubApiUrl !== manifestUrl) {
        if (manifestUrl) {
          logger.warn("inferyard_release_fallback", {
            url: manifestUrl,
            fallback_url: githubApiUrl,
            status: primaryResult?.status,
            elapsed_ms: Date.now() - startedAt,
            error: primaryResult?.error,
          });
        }
        const fallback = await fetchReleaseFromUrl(githubApiUrl, fetchFn, attemptTimeoutMs, signal);
        if (fallback.info) {
          if (useCache) {
            unavailableCache.delete(cacheKey);
            resolvedCache.set(cacheKey, fallback.info);
          }
          return fallback.info;
        }
      }
      if (useCache && !signal?.aborted) {
        unavailableCache.add(cacheKey);
      }
      return null;
    })();
  };

  const hasFallback = Boolean(manifestUrl && githubApiUrl && githubApiUrl !== manifestUrl);
  const outerTimeoutMs = hasFallback ? callerTimeoutMs * 2 : callerTimeoutMs;

  if (!useCache) {
    return runFetch(callerTimeoutMs);
  }

  let entry = inFlightCache.get(cacheKey);
  if (entry && entry.attemptTimeoutMs < callerTimeoutMs) {
    entry = undefined;
  }
  if (!entry) {
    const controller = new AbortController();
    const attemptTimeoutMs = callerTimeoutMs;
    const created: InFlightReleaseEntry = {
      controller,
      attemptTimeoutMs,
      waiters: 0,
      promise: Promise.resolve(null),
    };
    activeInFlightEntries.add(created);
    created.promise = runFetch(attemptTimeoutMs, controller.signal).finally(() => {
      activeInFlightEntries.delete(created);
      if (inFlightCache.get(cacheKey) === created) {
        inFlightCache.delete(cacheKey);
      }
    });
    inFlightCache.set(cacheKey, created);
    entry = created;
  }

  const activeEntry = entry;
  activeEntry.waiters += 1;

  return new Promise<InferYardReleaseInfo | null>((resolve) => {
    let settled = false;
    const finish = (value: InferYardReleaseInfo | null, timedOut: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeEntry.waiters = Math.max(0, activeEntry.waiters - 1);
      if (timedOut && activeEntry.waiters === 0) {
        activeEntry.controller.abort();
        if (inFlightCache.get(cacheKey) === activeEntry) {
          inFlightCache.delete(cacheKey);
        }
      }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null, true), outerTimeoutMs);
    activeEntry.promise.then(
      (value) => finish(value, false),
      () => finish(null, false),
    );
  });
}
