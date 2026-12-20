import { SITE_URL } from "@/lib/site";

import { normalizeSiteUrl } from "./constants";

export function resolveRuntimeSiteUrl(request?: Request): string {
  const configured = process.env.SITE_URL?.trim();
  if (configured) {
    return normalizeSiteUrl(configured);
  }
  if (request) {
    try {
      return normalizeSiteUrl(new URL(request.url).origin);
    } catch {
      return SITE_URL;
    }
  }
  return SITE_URL;
}
