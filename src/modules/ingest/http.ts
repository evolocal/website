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
}

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: DEFAULT_ACCEPT,
      ...options.headers,
    },
    signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
  });
  if (!response.ok) throw new HttpStatusError(response.status, url);
  return response.text();
}

export async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/json",
      ...options.headers,
    },
    signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
  });
  if (!response.ok) throw new HttpStatusError(response.status, url);
  return (await response.json()) as T;
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
