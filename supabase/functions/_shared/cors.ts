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

function readDenoEnv(key: string): string | undefined {
  const denoGlobal: unknown = Reflect.get(globalThis, "Deno");
  if (typeof denoGlobal !== "object" || denoGlobal === null) return undefined;
  const envObj: unknown = Reflect.get(denoGlobal, "env");
  if (typeof envObj !== "object" || envObj === null) return undefined;
  const getter: unknown = Reflect.get(envObj, "get");
  if (typeof getter !== "function") return undefined;
  const val: unknown = Reflect.apply(getter, envObj, [key]);
  return typeof val === "string" ? val : undefined;
}

export function shouldAllowLocalhostCors(): boolean {
  const explicit = readDenoEnv("ALLOW_LOCALHOST_CORS")?.trim().toLowerCase();
  if (explicit === "true" || explicit === "1") return true;
  if (explicit === "false" || explicit === "0") return false;
  const env = readDenoEnv("ENVIRONMENT")?.trim().toLowerCase();
  if (env === "production" || env === "prod") return false;
  if (env === "development" || env === "dev" || env === "local" || env === "test") return true;
  const supabaseUrl = readDenoEnv("SUPABASE_URL")?.trim() ?? "";
  if (supabaseUrl) {
    try {
      const parsed = new URL(supabaseUrl);
      return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    } catch {
      return false;
    }
  }
  return false;
}

export function isAllowedPrivilegedOrigin(
  origin: string,
  siteUrl?: string,
  allowLocalhost?: boolean,
): boolean {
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
    (allowLocalhost ?? shouldAllowLocalhostCors()) &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }
  const configuredOrigin = parseSiteOrigin(siteUrl);
  return configuredOrigin !== null && parsed.origin === configuredOrigin;
}

export function evaluatePrivilegedOrigin(
  req: Request,
  siteUrl?: string,
  allowLocalhost?: boolean,
): OriginPolicyResult {
  const origin = req.headers.get("origin");
  if (origin === null) {
    return { allowed: true, origin: null };
  }
  if (isAllowedPrivilegedOrigin(origin, siteUrl, allowLocalhost)) {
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
