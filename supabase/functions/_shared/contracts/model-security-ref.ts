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

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function asPlainObject(value: unknown): Record<string, unknown> | null {
  return isPlainObject(value) ? value : null;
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

export function extractPlatformFromRef(raw: string | null | undefined): string | null {
  const text = asNonEmptyString(raw);
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower.startsWith("ollama:")) return "ollama";
  if (lower.startsWith("hf://") || lower.startsWith("models--")) return "huggingface";
  if (lower.startsWith("modelscope://")) return "modelscope";
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const host = new URL(text).hostname.toLowerCase();
      if (HF_HOSTS.has(host)) return "huggingface";
      if (MS_HOSTS.has(host)) return "modelscope";
    } catch {
      return null;
    }
    return null;
  }
  const first = (text.split(/[?#]/, 1)[0] ?? "").split("/").filter(Boolean)[0]?.toLowerCase();
  if (!first) return null;
  if (HF_HOSTS.has(first)) return "huggingface";
  if (MS_HOSTS.has(first)) return "modelscope";
  return null;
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

function formatSegPair(segs: readonly string[], offset = 0): string | null {
  const owner = segs[offset];
  const repo = segs[offset + 1];
  return owner !== undefined && repo !== undefined ? formatRepoPair(owner, repo) : null;
}

export function normalizeSecurityRepoRef(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/^ollama:/i, "").trim();
  if (!text) return null;
  if (text.toLowerCase().startsWith("models--")) {
    const parts = text.slice(8).split("--");
    return parts.length === 2 ? formatSegPair(parts) : null;
  }
  const clean = text.split(/[?#]/, 1)[0] ?? "";
  const lower = clean.toLowerCase();
  if (lower.startsWith("hf://") || lower.startsWith("modelscope://")) {
    const segs = clean.slice(clean.indexOf("://") + 3).split("/").filter(Boolean);
    if (lower.startsWith("modelscope://") && segs[0]?.toLowerCase() === "models") segs.shift();
    return formatSegPair(segs);
  }
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const parsed = new URL(text);
      const host = parsed.hostname.toLowerCase();
      const segs = parsed.pathname.split("/").filter(Boolean);
      if (HF_HOSTS.has(host)) return formatSegPair(segs);
      if (MS_HOSTS.has(host)) {
        if (segs[0]?.toLowerCase() === "models") segs.shift();
        return formatSegPair(segs);
      }
      return null;
    } catch {
      return null;
    }
  }
  const segs = clean.split("/").filter(Boolean);
  const first = segs[0]?.toLowerCase();
  if (segs.length >= 3 && first !== undefined) {
    if (HF_HOSTS.has(first)) return formatSegPair(segs, 1);
    if (MS_HOSTS.has(first)) {
      const off = segs[1]?.toLowerCase() === "models" ? 2 : 1;
      return formatSegPair(segs, off);
    }
    return null;
  }
  return segs.length === 2 && !clean.includes("://") ? formatSegPair(segs) : null;
}

export function extractPublisherFromRepo(repo: string): string {
  const idx = repo.indexOf("/");
  return idx > 0 ? repo.slice(0, idx).toLowerCase() : "";
}

export function collectMany(fn: (v: string) => string | null, ...sources: unknown[]): string[] {
  const out: string[] = [];
  for (const src of sources) {
    for (const item of Array.isArray(src) ? src : [src]) {
      if (typeof item !== "string") continue;
      const norm = fn(item);
      if (norm) out.push(norm);
    }
  }
  return [...new Set(out)];
}

export function hasSecurityOverrideFlag(raw: unknown, depth = 0): boolean {
  if (depth > 5 || raw === null || raw === undefined || typeof raw !== "object") return false;
  if (Array.isArray(raw)) return raw.some((item) => hasSecurityOverrideFlag(item, depth + 1));
  const obj = asPlainObject(raw);
  if (!obj) return false;
  if (obj.security_override === true) return true;
  const nested = asPlainObject(obj.security);
  if (nested && (nested.override === true || nested.security_override === true)) return true;
  return Object.values(obj).some((v) =>
    Boolean(v && typeof v === "object" && hasSecurityOverrideFlag(v, depth + 1)),
  );
}
