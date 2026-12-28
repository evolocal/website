import { createLogger, safeUrlForLog, serializeError } from "@/lib/logger";
import {
  asCatalogRecord,
  parseOfficialCatalogData,
  type OfficialBenchmarkEntry,
  type OfficialCatalogData,
} from "@/modules/community/official-catalog-parser";
import { sha256HexSync } from "@/modules/community/sha256";

export {
  buildModelHomepageUrl,
  hasModelPlatform,
  matchesArtifactSearch,
  resolveArtifactAuthors,
  type ArtifactAuthorDisplay,
  type ModelHostLink,
  type ModelHostPlatform,
} from "@/modules/community/catalog-sources";

export {
  parseOfficialCatalogBundle,
  parseOfficialCatalogData,
  parseOfficialCatalogMeta,
  type CatalogArtifactMeta,
  type OfficialBenchmarkEntry,
  type OfficialCatalogData,
} from "@/modules/community/official-catalog-parser";

export const DEFAULT_CATALOG_BUNDLE_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
export const DEFAULT_CATALOG_META_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog-meta.json";

const SHA256_HEX = /^[0-9a-f]{64}$/i;
const logger = createLogger("community:official-catalog");

function monotonicNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function elapsedSince(startedAt: number): number {
  return Math.max(0, Math.round(monotonicNow() - startedAt));
}

export function resolveCatalogMetaUrl(
  bundleUrl = process.env.INFERYARD_CATALOG_BUNDLE_URL ?? DEFAULT_CATALOG_BUNDLE_URL,
  explicitMetaUrl = process.env.INFERYARD_CATALOG_META_URL,
): string | null {
  const explicit = explicitMetaUrl?.trim();
  if (explicit) {
    return explicit === "off" || explicit === "disabled" ? null : explicit;
  }
  const normalized = bundleUrl.trim();
  if (!normalized || normalized === "off" || normalized === "disabled") {
    return null;
  }
  if (normalized.endsWith("/catalog.bundle.json")) {
    return `${normalized.slice(0, -"/catalog.bundle.json".length)}/catalog-meta.json`;
  }
  return DEFAULT_CATALOG_META_URL;
}

export async function fetchOfficialCatalogSha256(options?: {
  metaUrl?: string | null;
  fetchImpl?: typeof fetch;
  browser?: boolean;
}): Promise<string | null> {
  const defaultMetaUrl = options?.browser
    ? resolveCatalogMetaUrl(
        process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL ?? DEFAULT_CATALOG_BUNDLE_URL,
        process.env.NEXT_PUBLIC_INFERYARD_CATALOG_META_URL,
      )
    : resolveCatalogMetaUrl();
  const url = options && "metaUrl" in options ? options.metaUrl : defaultMetaUrl;
  if (!url) return null;
  const logUrl = safeUrlForLog(url);
  const fetchFn = options?.fetchImpl ?? fetch;
  const startedAt = monotonicNow();
  const browser = Boolean(options?.browser);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const init: RequestInit = browser
      ? {
          mode: "cors",
          credentials: "omit",
          signal: controller.signal,
        }
      : {
          headers: {
            Accept: "application/json",
            "User-Agent": "InferYard-Website/1",
          },
          cache: "no-store",
          signal: controller.signal,
        };
    const res = await fetchFn(url, init);
    if (!res.ok) {
      logger.warn("official_catalog_meta_fetch_failed", {
        url: logUrl,
        status: res.status,
        elapsed_ms: elapsedSince(startedAt),
        browser,
      });
      return null;
    }
    const data = (await res.json()) as { sha256?: unknown };
    if (typeof data.sha256 === "string" && SHA256_HEX.test(data.sha256)) {
      return data.sha256.toLowerCase();
    }
    logger.warn("official_catalog_meta_fetch_failed", {
      url: logUrl,
      status: res.status,
      elapsed_ms: elapsedSince(startedAt),
      reason: "invalid_sha256",
      browser,
    });
    return null;
  } catch (err) {
    logger.warn("official_catalog_meta_fetch_failed", {
      url: logUrl,
      elapsed_ms: elapsedSince(startedAt),
      browser,
      error: serializeError(err),
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOfficialCatalogData(options?: {
  bundleUrl?: string;
  fetchImpl?: typeof fetch;
  strict?: boolean;
}): Promise<OfficialCatalogData> {
  const rawEnvUrl = process.env.INFERYARD_CATALOG_BUNDLE_URL?.trim();
  const url = (
    options?.bundleUrl !== undefined
      ? options.bundleUrl
      : rawEnvUrl || DEFAULT_CATALOG_BUNDLE_URL
  ).trim();
  const strict = Boolean(options?.strict);
  if (url === "off" || url === "disabled") {
    return { benchmarks: [], artifactMeta: {}, sha256: null, securityPolicy: null };
  }
  if (!url) {
    if (strict) {
      throw new Error(
        "Official catalog URL is empty while strict mode is enabled. Set ALLOW_EMPTY_OFFICIAL_CATALOG=1 to override.",
      );
    }
    return { benchmarks: [], artifactMeta: {}, sha256: null, securityPolicy: null };
  }
  const logUrl = safeUrlForLog(url);
  const fetchFn = options?.fetchImpl ?? fetch;
  const startedAt = monotonicNow();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let alreadyLogged = false;
  try {
    const res = await fetchFn(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "InferYard-Website/1",
      },
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      alreadyLogged = true;
      logger.error("official_catalog_fetch_failed", {
        url: logUrl,
        status: res.status,
        elapsed_ms: elapsedSince(startedAt),
        strict,
      });
      if (strict) {
        throw new Error(
          `Official catalog fetch failed (HTTP ${res.status}) for ${logUrl}. Set ALLOW_EMPTY_OFFICIAL_CATALOG=1 to override.`,
        );
      }
      return { benchmarks: [], artifactMeta: {}, sha256: null, securityPolicy: null };
    }
    const rawBytes = new Uint8Array(await res.arrayBuffer());
    const parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as unknown;
    if (!asCatalogRecord(parsed)) {
      alreadyLogged = true;
      const shapeErr = new Error(`Official catalog payload is not a JSON object from ${logUrl}`);
      logger.error("official_catalog_fetch_failed", {
        url: logUrl,
        status: res.status,
        elapsed_ms: elapsedSince(startedAt),
        strict,
        reason: "invalid_shape",
        error: serializeError(shapeErr),
      });
      if (strict) throw shapeErr;
      return { benchmarks: [], artifactMeta: {}, sha256: null, securityPolicy: null };
    }
    const sha256 = sha256HexSync(rawBytes);
    const catalogData = parseOfficialCatalogData(parsed);
    if (strict && catalogData.benchmarks.length === 0) {
      alreadyLogged = true;
      const emptyErr = new Error(
        `Official catalog returned 0 benchmarks from ${logUrl}. Set ALLOW_EMPTY_OFFICIAL_CATALOG=1 to override.`,
      );
      logger.error("official_catalog_fetch_failed", {
        url: logUrl,
        status: res.status,
        elapsed_ms: elapsedSince(startedAt),
        strict,
        reason: "empty_benchmarks",
        error: serializeError(emptyErr),
      });
      throw emptyErr;
    }
    return { ...catalogData, sha256 };
  } catch (err) {
    if (!alreadyLogged) {
      logger.error("official_catalog_fetch_failed", {
        url: logUrl,
        elapsed_ms: elapsedSince(startedAt),
        strict,
        error: serializeError(err),
      });
    }
    if (strict) {
      if (alreadyLogged) throw err;
      throw new Error(
        `Official catalog fetch failed for ${logUrl}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
    return { benchmarks: [], artifactMeta: {}, sha256: null, securityPolicy: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOfficialCatalogBrowser(options?: {
  bundleUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<OfficialCatalogData | null> {
  const rawEnvUrl = process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL?.trim();
  const url = (
    options?.bundleUrl !== undefined
      ? options.bundleUrl
      : rawEnvUrl || DEFAULT_CATALOG_BUNDLE_URL
  ).trim();
  if (!url || url === "off" || url === "disabled") {
    return null;
  }
  const logUrl = safeUrlForLog(url);
  const fetchFn = options?.fetchImpl ?? fetch;
  const startedAt = monotonicNow();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(url, {
      mode: "cors",
      credentials: "omit",
      signal: controller.signal,
    });
    if (!res.ok) {
      logger.warn("official_catalog_fetch_failed", {
        url: logUrl,
        status: res.status,
        elapsed_ms: elapsedSince(startedAt),
        browser: true,
      });
      return null;
    }
    const { benchmarks, artifactMeta, securityPolicy } = parseOfficialCatalogData(await res.json());
    if (benchmarks.length === 0) {
      logger.warn("official_catalog_fetch_failed", {
        url: logUrl,
        status: res.status,
        elapsed_ms: elapsedSince(startedAt),
        reason: Object.keys(artifactMeta).length === 0 ? "empty_payload" : "empty_benchmarks",
        browser: true,
      });
      return null;
    }
    return { benchmarks, artifactMeta, securityPolicy };
  } catch (err) {
    logger.warn("official_catalog_fetch_failed", {
      url: logUrl,
      elapsed_ms: elapsedSince(startedAt),
      browser: true,
      error: serializeError(err),
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface OfficialCatalogFetchSourceOptions {
  bundleUrl?: string;
  metaUrl?: string | null;
  fetchImpl?: typeof fetch;
}

interface OfficialCatalogFetchCacheOptions {
  knownSha256?: string | null;
  hasInitialData?: boolean;
}

type FetchOfficialCatalogIfChangedOptions = OfficialCatalogFetchSourceOptions &
  OfficialCatalogFetchCacheOptions;

export async function fetchOfficialCatalogIfChanged(
  options?: FetchOfficialCatalogIfChangedOptions,
): Promise<OfficialCatalogData | null> {
  const rawEnvUrl = process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL?.trim();
  const bundleUrl = (
    options?.bundleUrl !== undefined
      ? options.bundleUrl
      : rawEnvUrl || DEFAULT_CATALOG_BUNDLE_URL
  ).trim();
  if (!bundleUrl || bundleUrl === "off" || bundleUrl === "disabled") {
    return null;
  }

  const knownSha = options?.knownSha256?.trim().toLowerCase() ?? "";
  if (options?.hasInitialData && SHA256_HEX.test(knownSha)) {
    const metaUrl =
      options && "metaUrl" in options
        ? options.metaUrl
        : resolveCatalogMetaUrl(bundleUrl, process.env.NEXT_PUBLIC_INFERYARD_CATALOG_META_URL);
    const remoteSha = await fetchOfficialCatalogSha256({
      metaUrl,
      fetchImpl: options?.fetchImpl,
      browser: true,
    });
    if (!remoteSha || remoteSha === knownSha) {
      return null;
    }
  }

  return fetchOfficialCatalogBrowser({
    bundleUrl,
    fetchImpl: options?.fetchImpl,
  });
}

export async function fetchOfficialBenchmarks(): Promise<OfficialBenchmarkEntry[]> {
  const { benchmarks } = await fetchOfficialCatalogData();
  return benchmarks;
}
