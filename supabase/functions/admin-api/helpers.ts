export const TOOL_CATEGORY_META: Record<string, { label: string; en: string }> = {
  inference: { label: "推理引擎与运行时", en: "Inference runtimes" },
  chat: { label: "聊天客户端", en: "Chat clients" },
  rag: { label: "知识库与 RAG", en: "RAG & knowledge bases" },
  agent: { label: "Agent 与编程助手", en: "Agents & coding tools" },
  image: { label: "图像生成", en: "Image generation" },
  av: { label: "音频与视频", en: "Audio & video" },
  models: { label: "模型与格式", en: "Models & formats" },
  resources: { label: "资源与工具", en: "Resources" },
};

export const TOOL_CATEGORY_IDS = new Set(Object.keys(TOOL_CATEGORY_META));
export const PLATFORMS = new Set(["macos", "windows", "linux", "docker", "ios", "android", "web"]);
export const PRICING_MODELS = new Set(["open", "free", "freemium", "paid"]);
export const HARDWARE_TIERS = new Set(["cpu", "gpu", "high-end", "none"]);
export const FEED_ITEM_TYPES = new Set(["release", "blog", "paper", "news", "discussion", "video", "repo"]);
export const FEED_ITEM_STATUSES = new Set(["pending", "approved", "rejected", "archived"]);
export const SOURCE_TYPES = new Set(["rss", "github_releases", "hn_query", "arxiv_query"]);
export const SOURCE_TRUST_LEVELS = new Set(["official", "editorial", "community"]);
export const SUBMISSION_STATUSES = new Set(["pending", "approved", "rejected", "withdrawn"]);
export const USER_TRUST_LEVELS = new Set(["standard", "trusted", "blocked"]);

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CJK_RUN = /([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+)|([\p{L}\p{N}]+)/gu;
const STOP_SINGLE_CHARS = new Set("的了和与或及在是为对把被给从到这那也都就而等于");

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "fref",
  "fef",
  "spm",
  "share_source",
  "share_medium",
  "si",
  "tfns",
  "subaction",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "igshid",
]);

const ALWAYS_HTTPS = new Set([
  "github.com",
  "arxiv.org",
  "huggingface.co",
  "news.ycombinator.com",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "medium.com",
  "reddit.com",
  "www.reddit.com",
  "openai.com",
  "simonwillison.net",
]);

export type FieldErrors = Record<string, string[]>;

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors: FieldErrors };

export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const CPP_TERM_RE = /(?<![a-z0-9])c\+\+(?!\+)/g;
const CSHARP_TERM_RE = /(?<![a-z0-9])c#(?!#)/g;

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(CPP_TERM_RE, " cpp ")
    .replace(CSHARP_TERM_RE, " csharp ");
  for (const match of normalized.matchAll(CJK_RUN)) {
    const run = match[0];
    if (match[1] === undefined) {
      if (Array.from(run).length >= 2) tokens.push(run);
    } else {
      const chars = Array.from(run);
      if (chars.length === 1) {
        const [ch] = chars;
        if (ch && !STOP_SINGLE_CHARS.has(ch)) tokens.push(ch);
      } else {
        for (let i = 0; i < chars.length - 1; i++) tokens.push(`${chars[i]}${chars[i + 1]}`);
      }
    }
  }
  return tokens;
}

export function toSearchField(...parts: Array<string | null | undefined>): string {
  return [...new Set(parts.flatMap((part) => (part ? tokenize(part) : [])))].join(" ");
}

export function repoFullNameOf(repoUrl: string | null | undefined): string | null {
  const match = repoUrl ? /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/.exec(repoUrl) : null;
  return match?.[1] && match?.[2] ? `${match[1]}/${match[2]}` : null;
}

export function canonicalizeUrl(input: string): string {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return trimmed;

  const host = url.hostname.toLowerCase();
  if (ALWAYS_HTTPS.has(host)) url.protocol = "https:";
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
    url.port = "";
  }
  url.username = "";
  url.password = "";
  url.hash = "";

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    if (id) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  }
  if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
    const id = url.searchParams.get("v");
    if (id) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  }
  if (host === "arxiv.org") {
    const match = url.pathname.match(/^\/(?:abs|pdf)\/((?:[a-z-]+\/)?\d+\.\d+)(?:v\d+)?/i);
    if (match) return `https://arxiv.org/abs/${match[1]}`;
  }

  const kept: Array<[string, string]> = [];
  url.searchParams.sort();
  for (const [name, value] of url.searchParams) {
    const lower = name.toLowerCase();
    if (!lower.startsWith("utm_") && !TRACKING_PARAMS.has(lower)) {
      kept.push([name, value]);
    }
  }
  url.search = kept.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join("&");
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.slice(0, -1);

  return url.toString().replace(/%7E/gi, "~");
}

export async function sha1Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function addError(errors: FieldErrors, key: string, msg: string) {
  (errors[key] ??= []).push(msg);
}

function parseOptionalBoolean(
  value: unknown,
  defaultValue: boolean,
  errors: FieldErrors,
  field: string,
): boolean {
  if (value === undefined) return defaultValue;
  if (typeof value !== "boolean") {
    addError(errors, field, "必须为布尔值");
    return defaultValue;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseMutationError(value: unknown): { message: string; code?: string } | null {
  if (!isRecord(value) || typeof value.message !== "string") return null;
  return typeof value.code === "string"
    ? { message: value.message, code: value.code }
    : { message: value.message };
}

export async function executeMutationReturningCount(
  query: unknown,
  selectColumn = "id",
): Promise<{ count: number; error: { message: string; code?: string } | null }> {
  const target =
    isRecord(query) && typeof query.select === "function"
      ? Reflect.apply(query.select, query, [selectColumn])
      : query;
  const res: unknown = await Promise.resolve(target);
  if (!isRecord(res)) return { count: 0, error: null };
  const error = parseMutationError(res.error);
  if (error) return { count: 0, error };
  if (Array.isArray(res.data)) return { count: res.data.length, error: null };
  if (res.data === null || res.data === undefined) return { count: 0, error: null };
  return { count: 1, error: null };
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asOptionalString(value: unknown): string | null {
  const s = asTrimmedString(value);
  return s.length > 0 ? s : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").map((s) => s.trim()).filter(Boolean);
}

export interface ValidFeedItemEdit {
  titleZh: string | null;
  summaryZh: string | null;
  url: string;
  itemType: string;
  isFeatured: boolean;
}

export function validateFeedItemEdit(raw: unknown): ValidationResult<ValidFeedItemEdit> {
  const obj: Record<string, unknown> = isRecord(raw) ? raw : {};
  const errors: FieldErrors = {};

  const titleZh = asOptionalString(obj.titleZh);
  if (titleZh && titleZh.length > 200) addError(errors, "titleZh", "中文标题不超过 200 字");

  const summaryZh = asOptionalString(obj.summaryZh);
  if (summaryZh && summaryZh.length > 500) addError(errors, "summaryZh", "中文导读不超过 500 字");

  const url = asTrimmedString(obj.url);
  if (!isHttpUrl(url)) addError(errors, "url", "必须是 http 或 https 链接");

  const itemType = asTrimmedString(obj.itemType);
  if (!FEED_ITEM_TYPES.has(itemType)) addError(errors, "itemType", "内容类型不合法");

  const isFeatured = parseOptionalBoolean(obj.isFeatured, false, errors, "isFeatured");

  if (Object.keys(errors).length > 0) {
    return { ok: false, error: "请检查标出的字段", fieldErrors: errors };
  }
  return { ok: true, data: { titleZh, summaryZh, url, itemType, isFeatured } };
}

export interface ValidToolInput {
  slug: string;
  name: string;
  tagline: string;
  summary: string;
  bestFor: string;
  highlights: string[];
  category: string;
  platforms: string[];
  license: string;
  isOpenSource: boolean;
  pricing: string;
  hardware: string;
  hardwareNote: string | null;
  websiteUrl: string;
  repoUrl: string | null;
  docsUrl: string | null;
  featured: boolean;
  published: boolean;
}

export function validateToolInput(raw: unknown): ValidationResult<ValidToolInput> {
  const obj: Record<string, unknown> = isRecord(raw) ? raw : {};
  const errors: FieldErrors = {};

  const slug = asTrimmedString(obj.slug);
  if (!SLUG_RE.test(slug)) addError(errors, "slug", "slug 只允许小写字母、数字和短横线");

  const name = asTrimmedString(obj.name);
  if (name.length < 1 || name.length > 60) addError(errors, "name", "名称需 1～60 字");

  const tagline = asTrimmedString(obj.tagline);
  if (tagline.length < 6 || tagline.length > 40) addError(errors, "tagline", "一句话定位需 6～40 字");

  const summary = asTrimmedString(obj.summary);
  if (summary.length < 40 || summary.length > 220) addError(errors, "summary", "介绍需 40～220 字");

  const bestFor = asTrimmedString(obj.bestFor);
  if (bestFor.length < 4 || bestFor.length > 60) addError(errors, "bestFor", "最适合谁需 4～60 字");

  const highlights = asStringArray(obj.highlights);
  if (highlights.length !== 3 || highlights.some((h) => h.length < 4 || h.length > 50)) {
    addError(errors, "highlights", "要点必须恰好 3 条，每条 4～50 字");
  }

  const category = asTrimmedString(obj.category);
  if (!TOOL_CATEGORY_IDS.has(category)) addError(errors, "category", "分类不合法");

  let platforms: string[] = [];
  if (!Array.isArray(obj.platforms)) {
    addError(errors, "platforms", "至少选择一个运行平台");
  } else {
    const validPlatforms: string[] = [];
    const invalidPlatforms: string[] = [];
    for (const item of obj.platforms) {
      if (typeof item !== "string") {
        invalidPlatforms.push(String(item));
        continue;
      }
      const trimmed = item.trim();
      if (!PLATFORMS.has(trimmed)) {
        invalidPlatforms.push(trimmed || "(empty)");
        continue;
      }
      validPlatforms.push(trimmed);
    }
    if (invalidPlatforms.length > 0) {
      addError(errors, "platforms", `包含不支持的运行平台：${invalidPlatforms.join(", ")}`);
    } else {
      platforms = [...new Set(validPlatforms)];
      if (platforms.length < 1) addError(errors, "platforms", "至少选择一个运行平台");
    }
  }

  const license = asTrimmedString(obj.license);
  if (license.length < 1 || license.length > 40) addError(errors, "license", "许可证需 1～40 字");

  const pricing = asTrimmedString(obj.pricing);
  if (!PRICING_MODELS.has(pricing)) addError(errors, "pricing", "收费模式不合法");

  const hardware = asTrimmedString(obj.hardware);
  if (!HARDWARE_TIERS.has(hardware)) addError(errors, "hardware", "算力门槛不合法");

  const hardwareNote = asOptionalString(obj.hardwareNote);
  if (hardwareNote && hardwareNote.length > 120) addError(errors, "hardwareNote", "硬件说明不超过 120 字");

  const websiteUrl = asTrimmedString(obj.websiteUrl);
  if (!isHttpUrl(websiteUrl)) addError(errors, "websiteUrl", "官网必须是 http 或 https 链接");

  const repoUrl = asOptionalString(obj.repoUrl);
  if (repoUrl && !isHttpUrl(repoUrl)) addError(errors, "repoUrl", "仓库必须是 http 或 https 链接");

  const docsUrl = asOptionalString(obj.docsUrl);
  if (docsUrl && !isHttpUrl(docsUrl)) addError(errors, "docsUrl", "文档必须是 http 或 https 链接");

  const isOpenSource = parseOptionalBoolean(obj.isOpenSource, false, errors, "isOpenSource");
  const featured = parseOptionalBoolean(obj.featured, false, errors, "featured");
  const published = parseOptionalBoolean(obj.published, true, errors, "published");

  if (Object.keys(errors).length > 0) {
    return { ok: false, error: "请检查标出的字段", fieldErrors: errors };
  }

  return {
    ok: true,
    data: {
      slug,
      name,
      tagline,
      summary,
      bestFor,
      highlights,
      category,
      platforms,
      license,
      isOpenSource,
      pricing,
      hardware,
      hardwareNote,
      websiteUrl,
      repoUrl,
      docsUrl,
      featured,
      published,
    },
  };
}

export interface ValidSourceEndpoints {
  url: string | null;
  query: string | null;
  homeUrl: string | null;
}

export interface ValidSourceFiltering {
  minScore: number | null;
  note: string | null;
}

export interface ValidSourceInput extends ValidSourceEndpoints, ValidSourceFiltering {
  name: string;
  type: string;
  trust: string;
  autoApprove: boolean;
  enabled: boolean;
}

export function validateSourceInput(raw: unknown): ValidationResult<ValidSourceInput> {
  const obj: Record<string, unknown> = isRecord(raw) ? raw : {};
  const errors: FieldErrors = {};

  const name = asTrimmedString(obj.name);
  if (name.length < 1 || name.length > 60) addError(errors, "name", "名称需 1～60 字");

  const type = asTrimmedString(obj.type);
  if (!SOURCE_TYPES.has(type)) addError(errors, "type", "类型不合法");

  const url = asOptionalString(obj.url);
  if (url && !isHttpUrl(url)) addError(errors, "url", "地址必须是 http 或 https 链接");

  const query = asOptionalString(obj.query);
  if (query && query.length > 200) addError(errors, "query", "查询词不超过 200 字");

  const homeUrl = asOptionalString(obj.homeUrl);
  if (homeUrl && !isHttpUrl(homeUrl)) addError(errors, "homeUrl", "主页必须是 http 或 https 链接");

  const trust = asTrimmedString(obj.trust);
  if (!SOURCE_TRUST_LEVELS.has(trust)) addError(errors, "trust", "可信度不合法");

  const isQuery = type === "hn_query" || type === "arxiv_query";
  if (isQuery && !query) addError(errors, "query", "检索型来源必须填写查询词");
  if (!isQuery && !url) addError(errors, "url", "必须填写订阅地址");

  let minScore: number | null = null;
  if (obj.minScore !== undefined && obj.minScore !== null && obj.minScore !== "") {
    let parsed = Number.NaN;
    if (typeof obj.minScore === "number") {
      parsed = obj.minScore;
    } else if (typeof obj.minScore === "string") {
      const trimmedScore = obj.minScore.trim();
      if (/^\d+$/.test(trimmedScore)) {
        parsed = Number(trimmedScore);
      }
    }
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 20) {
      addError(errors, "minScore", "最低分数阈值需为 0～20 的整数");
    } else {
      minScore = parsed;
    }
  }

  const autoApprove = parseOptionalBoolean(obj.autoApprove, false, errors, "autoApprove");
  const enabled = parseOptionalBoolean(obj.enabled, true, errors, "enabled");

  const note = asOptionalString(obj.note);
  if (note && note.length > 200) addError(errors, "note", "备注不超过 200 字");

  if (Object.keys(errors).length > 0) {
    return { ok: false, error: "请检查标出的字段", fieldErrors: errors };
  }

  return {
    ok: true,
    data: {
      name,
      type,
      url,
      query,
      homeUrl,
      trust,
      autoApprove,
      enabled,
      minScore,
      note,
    },
  };
}
