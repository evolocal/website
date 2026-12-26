const EVOLOCAL_SUBDOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.evolocal\.ai$/;

const BASE_ALLOWED_HEADERS =
  "authorization, x-client-info, apikey, content-type, x-request-id";

export type OriginPolicyResult =
  | { allowed: true; origin: string | null }
  | { allowed: false; origin: string };

function parseExactOrigin(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed !== raw || trimmed === "null") return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.origin !== trimmed) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseSiteOrigin(siteUrl?: string): string | null {
  const trimmed = siteUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin !== "null" ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function isAllowedPrivilegedOrigin(origin: string, siteUrl?: string): boolean {
  const parsed = parseExactOrigin(origin);
  if (!parsed) return false;
  if (
    parsed.protocol === "https:" &&
    parsed.port === "" &&
    (parsed.hostname === "evolocal.ai" || EVOLOCAL_SUBDOMAIN_RE.test(parsed.hostname))
  ) {
    return true;
  }
  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }
  const configuredOrigin = parseSiteOrigin(siteUrl);
  return configuredOrigin !== null && parsed.origin === configuredOrigin;
}

export function evaluatePrivilegedOrigin(req: Request, siteUrl?: string): OriginPolicyResult {
  const origin = req.headers.get("origin");
  if (origin === null) {
    return { allowed: true, origin: null };
  }
  if (isAllowedPrivilegedOrigin(origin, siteUrl)) {
    return { allowed: true, origin };
  }
  return { allowed: false, origin };
}

export function buildPrivilegedCorsHeaders(
  allowedOrigin: string | null,
  allowMethods: string,
): Record<string, string> {
  return {
    ...(allowedOrigin ? { "Access-Control-Allow-Origin": allowedOrigin } : {}),
    Vary: "Origin",
    "Access-Control-Allow-Headers": BASE_ALLOWED_HEADERS,
    "Access-Control-Expose-Headers": "X-Request-Id",
    "Access-Control-Allow-Methods": allowMethods,
  };
}

export function originNotAllowedResponse(requestId?: string): Response {
  return new Response(JSON.stringify({ error: "origin_not_allowed" }), {
    status: 403,
    headers: {
      Vary: "Origin",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      ...(requestId ? { "X-Request-Id": requestId } : {}),
    },
  });
}
