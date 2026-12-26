import { SITE_URL } from "@/lib/site";

// 保留 Mozilla/5.0 前缀，避免被拦截非浏览器 UA 的 WAF 拒绝。
export const USER_AGENT = `Mozilla/5.0 (compatible; EvoLocalLab/0.1; +${SITE_URL})`;

const DEFAULT_ACCEPT =
  "application/rss+xml, application/atom+xml, application/xml;q=0.9, application/json;q=0.8, text/html;q=0.7, */*;q=0.5";

export class HttpStatusError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP ${status} ${url}`);
    this.name = "HttpStatusError";
  }
}

export interface FetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  if (typeof reason === "string" && reason.length > 0) return new Error(reason);
  return new DOMException("The operation was aborted", "AbortError");
}

export function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw abortError(signal);
  }
}

export function combineAbortSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
}

const CONTENT_TYPE_CHARSET_RE = /(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i;
const XML_ENCODING_RE = /^\s*<\?xml\b[^>]*\bencoding\s*=\s*(?:"([^"]+)"|'([^']+)')/i;
const META_CHARSET_RE = /<meta\b[^>]*\bcharset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'/>;]+))/i;

function detectBomCharset(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  return null;
}

function extractHeaderCharset(contentType: string | null): string | null {
  if (!contentType) return null;
  const match = CONTENT_TYPE_CHARSET_RE.exec(contentType);
  const label = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
  return label || null;
}

function extractDocumentCharset(bytes: Uint8Array): string | null {
  const sampleLen = Math.min(bytes.length, 1024);
  let ascii = "";
  for (let i = 0; i < sampleLen; i += 1) {
    ascii += String.fromCharCode(bytes[i]!);
  }

  const xmlMatch = XML_ENCODING_RE.exec(ascii.slice(0, 256));
  const xmlEnc = (xmlMatch?.[1] ?? xmlMatch?.[2] ?? "").trim();
  if (xmlEnc) return xmlEnc;

  const metaMatch = META_CHARSET_RE.exec(ascii);
  const metaEnc = (metaMatch?.[1] ?? metaMatch?.[2] ?? metaMatch?.[3] ?? "").trim();
  return metaEnc || null;
}

function tryDecode(bytes: Uint8Array, label: string): string | null {
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return null;
  }
}

export async function decodeResponseText(response: Response): Promise<string> {
  if (typeof response.arrayBuffer !== "function") {
    return response.text();
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) return "";

  const candidates = [
    detectBomCharset(bytes),
    extractHeaderCharset(response.headers?.get("content-type") ?? null),
    extractDocumentCharset(bytes),
  ];

  for (const label of candidates) {
    if (!label) continue;
    const decoded = tryDecode(bytes, label);
    if (decoded !== null) return decoded;
  }

  return new TextDecoder("utf-8").decode(bytes);
}

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  assertNotAborted(options.signal);
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: DEFAULT_ACCEPT,
      ...options.headers,
    },
    signal: combineAbortSignal(options.timeoutMs ?? 20_000, options.signal),
  });
  assertNotAborted(options.signal);
  if (!response.ok) throw new HttpStatusError(response.status, url);
  const text = await decodeResponseText(response);
  assertNotAborted(options.signal);
  return text;
}

export async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  assertNotAborted(options.signal);
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/json",
      ...options.headers,
    },
    signal: combineAbortSignal(options.timeoutMs ?? 20_000, options.signal),
  });
  assertNotAborted(options.signal);
  if (!response.ok) throw new HttpStatusError(response.status, url);
  const data = (await response.json()) as T;
  assertNotAborted(options.signal);
  return data;
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
