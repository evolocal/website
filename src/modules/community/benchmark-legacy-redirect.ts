import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import { trackForSuite } from "@/modules/community/benchmark-tracks";
import { parseHashTab } from "@/modules/community/benchmark-url-state";

const PASSTHROUGH_KEYS = [
  "q",
  "hw",
  "engine",
  "quant",
  "platform",
  "reasoning",
  "tuning",
  "agent",
  "ctx",
  "sort",
  "dir",
] as const;

export function resolveLegacyBenchmarksRedirect(
  queryString: string,
  hash = "",
  locale: Locale = DEFAULT_LOCALE,
): string | null {
  const params = new URLSearchParams(queryString);
  const rawTab = params.get("tab")?.trim().toLowerCase() ?? "";
  const hashTab = parseHashTab(hash);
  const effectiveTab = rawTab || hashTab || "";
  const rawSuite = params.get("suite")?.trim().toLowerCase() ?? "";

  const hasLegacyFilter = PASSTHROUGH_KEYS.some((key) => {
    const val = params.get(key)?.trim();
    return Boolean(val) && val !== "all";
  });

  if (!effectiveTab && !rawSuite && !hasLegacyFilter) {
    return null;
  }

  const nextParams = new URLSearchParams();
  for (const key of PASSTHROUGH_KEYS) {
    const val = params.get(key)?.trim();
    if (val && val !== "all") {
      nextParams.set(key, val);
    }
  }

  if (effectiveTab === "submissions") {
    if (rawSuite && rawSuite !== "all") {
      nextParams.set("suite", rawSuite);
    }
    const base = localizePath("/benchmarks/submissions", locale);
    const qs = nextParams.toString();
    return qs ? `${base}?${qs}` : base;
  }

  const matchedTrack = trackForSuite(rawSuite);
  const targetTrack = matchedTrack ?? "core";
  if (effectiveTab === "official") {
    nextParams.set("source", "official");
  } else if (effectiveTab === "aggregates") {
    nextParams.set("source", "community");
  }

  const base = localizePath(`/benchmarks/${targetTrack}`, locale);
  const qs = nextParams.toString();
  return qs ? `${base}?${qs}` : base;
}
