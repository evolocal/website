export function resolveSafeNext(nextRaw: string | null): string {
  const candidateRaw = nextRaw || "/me";
  if (
    !candidateRaw.startsWith("/") ||
    candidateRaw.startsWith("//") ||
    candidateRaw.includes("\\")
  ) {
    return "/me";
  }
  try {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://evolocal.invalid";
    const parsed = new URL(candidateRaw, origin);
    const candidate = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    const reparsed = new URL(candidate, origin);
    if (
      parsed.origin === origin &&
      reparsed.origin === origin &&
      parsed.pathname.startsWith("/") &&
      !parsed.pathname.startsWith("//") &&
      !parsed.pathname.includes("\\")
    ) {
      return candidate;
    }
  } catch {
    return "/me";
  }
  return "/me";
}
