export const ALLOW_METHODS = "GET, HEAD, OPTIONS";
export const PUBLIC_CACHE_CONTROL =
  "public, max-age=30, s-maxage=300, stale-while-revalidate=600";
export const NO_STORE_CACHE_CONTROL = "no-store";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": ALLOW_METHODS,
  "Access-Control-Allow-Headers": "If-None-Match, Accept",
  "Access-Control-Expose-Headers": "ETag, Cache-Control",
} as const;

export const CORS_PREFLIGHT_HEADERS = {
  ...CORS_HEADERS,
  "Access-Control-Max-Age": "86400",
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const slash = header.lastIndexOf("/");
  if (slash < 0) return null;
  const rawTotal = header.slice(slash + 1).trim();
  if (!/^\d+$/.test(rawTotal)) return null;
  const parsed = Number.parseInt(rawTotal, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function parsePostgrestErrorBody(
  rawText: string,
  status: number,
): { code: unknown; message: string } {
  let code: unknown;
  let message = rawText || `http_${status}`;
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (isRecord(parsed)) {
      code = parsed.code;
      if (typeof parsed.message === "string" && parsed.message) {
        message = parsed.message;
      }
    }
  } catch {
  }
  return { code, message };
}

export function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  if (isRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalizeJsonValue(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

export async function computeStrongEtag(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `"${hex}"`;
}

function stripWeakPrefix(entityTag: string): string {
  return entityTag.startsWith("W/") ? entityTag.slice(2) : entityTag;
}

export function matchesIfNoneMatch(headerValue: string | null, currentEtag: string): boolean {
  if (!headerValue) return false;
  const trimmed = headerValue.trim();
  if (!trimmed) return false;
  if (trimmed === "*") return true;

  const currentOpaqueTag = stripWeakPrefix(currentEtag.trim());
  if (!currentOpaqueTag.startsWith('"') || !currentOpaqueTag.endsWith('"')) {
    return false;
  }

  let i = 0;
  const len = trimmed.length;
  while (i < len) {
    while (i < len && (trimmed[i] === " " || trimmed[i] === "\t" || trimmed[i] === ",")) {
      i++;
    }
    if (i >= len) break;

    if (trimmed[i] === "W" && trimmed[i + 1] === "/") {
      i += 2;
    }

    if (trimmed[i] !== '"') {
      while (i < len && trimmed[i] !== ",") i++;
      continue;
    }

    const start = i;
    i++;
    while (i < len && trimmed[i] !== '"') {
      i++;
    }
    if (i >= len) {
      break;
    }
    i++;
    const opaqueTag = trimmed.slice(start, i);

    while (i < len && (trimmed[i] === " " || trimmed[i] === "\t")) {
      i++;
    }
    if (i === len || trimmed[i] === ",") {
      if (opaqueTag === currentOpaqueTag) {
        return true;
      }
    } else {
      while (i < len && trimmed[i] !== ",") i++;
    }
  }

  return false;
}

export function errorResponse(
  status: number,
  error: string,
  options?: { headOnly?: boolean; requestId?: string; extraHeaders?: Record<string, string> },
): Response {
  const body = options?.headOnly ? null : JSON.stringify({ error });
  return new Response(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": NO_STORE_CACHE_CONTROL,
      ...(options?.requestId ? { "X-Request-Id": options.requestId } : {}),
      ...options?.extraHeaders,
    },
  });
}
