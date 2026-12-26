const SHA256_RE = /^[0-9a-f]{64}$/i;
const REV_RE = /^[0-9a-f]{40}$/i;
const REPO_SEG_RE = /^[A-Za-z0-9._-]+$/;
const HF_HOSTS = new Set([
  "huggingface.co",
  "www.huggingface.co",
  "hf.co",
  "www.hf.co",
  "hf-mirror.com",
  "www.hf-mirror.com",
]);
const MS_HOSTS = new Set(["modelscope.cn", "www.modelscope.cn"]);

export function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function safeExternalAdvisoryUrl(raw: unknown): string | undefined {
  const text = asNonEmptyString(raw);
  if (!text) return undefined;
  try {
    const parsed = new URL(text);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeSha256Hex(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^sha256:/i, "");
  return SHA256_RE.test(cleaned) ? cleaned.toLowerCase() : null;
}

export function normalizeRevisionHex(raw: string | null | undefined): string | null {
  const text = asNonEmptyString(raw);
  return text && REV_RE.test(text) ? text.toLowerCase() : null;
}

export function extractRevisionFromRef(raw: string | null | undefined): string | null {
  const text = asNonEmptyString(raw);
  if (!text) return null;
  const atMatch = /@([0-9a-f]{40})(?:[/?#]|$)/i.exec(text);
  if (atMatch?.[1]) return atMatch[1].toLowerCase();
  const pathMatch = /\/(?:resolve|blob|commit|tree)\/([0-9a-f]{40})(?:[/?#]|$)/i.exec(text);
  return pathMatch?.[1] ? pathMatch[1].toLowerCase() : null;
}

function formatRepoPair(ownerRaw: string, repoRaw: string): string | null {
  const owner = ownerRaw.trim();
  const baseRepo = (repoRaw.trim().split(/[:@]/, 1)[0] ?? "").trim();
  const repo = baseRepo.toLowerCase().endsWith(".git") ? baseRepo.slice(0, -4) : baseRepo;
  if (!owner || !repo || owner === "." || owner === ".." || repo === "." || repo === "..") {
    return null;
  }
  return REPO_SEG_RE.test(owner) && REPO_SEG_RE.test(repo)
    ? `${owner.toLowerCase()}/${repo.toLowerCase()}`
    : null;
}

export function normalizeSecurityRepoRef(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/^ollama:/i, "").trim();
  if (!text) return null;
  if (text.toLowerCase().startsWith("models--")) {
    const parts = text.slice(8).split("--");
    return parts.length === 2 ? formatRepoPair(parts[0]!, parts[1]!) : null;
  }
  const clean = text.split(/[?#]/, 1)[0] ?? "";
  const lower = clean.toLowerCase();
  if (lower.startsWith("hf://") || lower.startsWith("modelscope://")) {
    const segs = clean.slice(clean.indexOf("://") + 3).split("/").filter(Boolean);
    if (lower.startsWith("modelscope://") && segs[0]?.toLowerCase() === "models") segs.shift();
    return segs.length >= 2 ? formatRepoPair(segs[0]!, segs[1]!) : null;
  }
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const parsed = new URL(text);
      const host = parsed.hostname.toLowerCase();
      const segs = parsed.pathname.split("/").filter(Boolean);
      if (HF_HOSTS.has(host)) return segs.length >= 2 ? formatRepoPair(segs[0]!, segs[1]!) : null;
      if (MS_HOSTS.has(host)) {
        if (segs[0]?.toLowerCase() === "models") segs.shift();
        return segs.length >= 2 ? formatRepoPair(segs[0]!, segs[1]!) : null;
      }
      return null;
    } catch {
      return null;
    }
  }
  const segs = clean.split("/").filter(Boolean);
  if (segs.length >= 3) {
    const first = segs[0]!.toLowerCase();
    if (HF_HOSTS.has(first)) return formatRepoPair(segs[1]!, segs[2]!);
    if (MS_HOSTS.has(first)) {
      const off = segs[1]?.toLowerCase() === "models" ? 2 : 1;
      return segs.length >= off + 2 ? formatRepoPair(segs[off]!, segs[off + 1]!) : null;
    }
    return null;
  }
  return segs.length === 2 && !clean.includes("://") ? formatRepoPair(segs[0]!, segs[1]!) : null;
}

export function extractPublisherFromRepo(repo: string): string {
  const idx = repo.indexOf("/");
  return idx > 0 ? repo.slice(0, idx).toLowerCase() : "";
}
