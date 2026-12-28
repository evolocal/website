import { z } from "zod";

import { toSearchField } from "@/modules/search/tokenize";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const dateStringSchema = z
  .string()
  .trim()
  .refine((value) => !Number.isNaN(Date.parse(value)), "日期格式不合法");

const rawFrontMatterSchema = z.object({
  slug: z.string().regex(SLUG_RE).optional(),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(10).max(240).optional(),
  summary: z.string().trim().min(10).max(240).optional(),
  author: z.string().trim().min(1).max(60).optional(),
  authors: z.array(z.string().trim().min(1).max(60)).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  date: dateStringSchema,
  updatedAt: dateStringSchema.optional(),
  lastmod: dateStringSchema.optional(),
  draft: z.boolean().default(false),
});

export interface BlogPostSummary {
  slug: string;
  issueNumber: number;
  title: string;
  description: string;
  summary: string;
  author: string;
  tags: string[];
  publishedAt: Date;
  updatedAt: Date;
  readingMinutes: number;
  searchTitle: string;
  searchBody: string;
}

export interface BlogPost extends BlogPostSummary {
  body: string;
}

export interface ParsedBlogSource {
  slug: string;
  title: string;
  description: string;
  summary: string;
  author: string;
  tags: string[];
  publishedAt: Date;
  updatedAt: Date;
  draft: boolean;
  body: string;
  readingMinutes: number;
  searchTitle: string;
  searchBody: string;
}

function unquote(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1);
  }
  return value;
}

function parseYamlInlineList(inner: string, fallbackSlug: string): string[] {
  const items: string[] = [];
  let i = 0;
  const len = inner.length;
  while (i < len) {
    while (i < len && (inner[i] === " " || inner[i] === "\t" || inner[i] === ",")) i++;
    if (i >= len) break;
    const ch = inner[i];
    if (ch === undefined) break;
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let value = "";
      let closed = false;
      while (i < len) {
        const c = inner[i];
        if (c === undefined) break;
        if (quote === "'" && c === "'" && inner[i + 1] === "'") {
          value += "'";
          i += 2;
          continue;
        }
        const next = inner[i + 1];
        if (quote === '"' && c === "\\" && next !== undefined) {
          value += next === "n" ? "\n" : next === "t" ? "\t" : next;
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          closed = true;
          break;
        }
        value += c;
        i++;
      }
      if (!closed) {
        throw new Error(`博客 ${fallbackSlug} front matter 列表引号未闭合`);
      }
      while (i < len && (inner[i] === " " || inner[i] === "\t")) i++;
      if (i < len && inner[i] !== ",") {
        throw new Error(`博客 ${fallbackSlug} front matter 列表语法不合法`);
      }
      if (i < len && inner[i] === ",") i++;
      const trimmed = value.trim();
      if (trimmed) items.push(trimmed);
    } else {
      let value = "";
      while (i < len) {
        const c = inner[i];
        if (c === undefined || c === ",") break;
        value += c;
        i++;
      }
      if (i < len && inner[i] === ",") i++;
      const trimmed = value.trim();
      if (trimmed) items.push(trimmed);
    }
  }
  return items;
}

function parseScalarOrList(raw: string, fallbackSlug: string): unknown {
  const value = raw.trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (value.startsWith("[") && value.endsWith("]")) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item));
    } catch {
      const inner = value.slice(1, -1).trim();
      if (!inner) return [];
      return parseYamlInlineList(inner, fallbackSlug);
    }
  }
  return unquote(value);
}

function parseFrontMatterBlock(block: string, fallbackSlug: string): Record<string, unknown> {
  const result: Record<string, unknown> = Object.create(null);
  for (const line of block.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    const [, key, raw] = match;
    if (key && raw !== undefined) {
      if (Object.hasOwn(result, key)) {
        throw new Error(`博客 ${fallbackSlug} front matter 存在重复字段：${key}`);
      }
      result[key] = parseScalarOrList(raw, fallbackSlug);
    }
  }
  return result;
}

export function stripMarkdownForMetrics(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[`*_>#|~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function estimateReadingMinutes(markdown: string): number {
  const plain = stripMarkdownForMetrics(markdown);
  const cjkChars = (plain.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu) ?? []).length;
  const latinWords = (plain.match(/[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*/g) ?? []).length;
  const minutes = cjkChars / 350 + latinWords / 200;
  return Math.max(1, Math.round(minutes));
}

export function formatIssueNumber(issueNumber: number): string {
  return `NO.${String(issueNumber).padStart(2, "0")}`;
}

export function parseBlogPostSource(source: string, fallbackSlug: string): ParsedBlogSource {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*)|$)/.exec(text);
  if (!match || !match[1]) {
    throw new Error(`博客文件 ${fallbackSlug} 缺少 front matter`);
  }

  const raw = parseFrontMatterBlock(match[1], fallbackSlug);
  const parsed = rawFrontMatterSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("；");
    throw new Error(`博客 ${fallbackSlug} 元数据不合法：${issues}`);
  }

  const slug = parsed.data.slug ?? fallbackSlug;
  if (!SLUG_RE.test(slug)) {
    throw new Error(`博客 slug 不合法：${slug}`);
  }

  const summary = parsed.data.summary ?? parsed.data.description;
  const description = parsed.data.description ?? parsed.data.summary;
  if (!summary || !description) {
    throw new Error(`博客 ${slug} 至少需要提供 summary 或 description`);
  }

  const body = (match[2] ?? "").trim();
  if (body.length < 100) {
    throw new Error(`博客 ${slug} 正文过短（${body.length} 字）`);
  }

  const publishedAt = new Date(parsed.data.date);
  const updatedRaw = parsed.data.updatedAt ?? parsed.data.lastmod ?? parsed.data.date;
  const updatedAt = new Date(updatedRaw);
  const author = parsed.data.author ?? parsed.data.authors?.[0] ?? "EvoLocal Lab";
  const plainBody = stripMarkdownForMetrics(body);

  return {
    slug,
    title: parsed.data.title,
    description,
    summary,
    author,
    tags: parsed.data.tags,
    publishedAt,
    updatedAt,
    draft: parsed.data.draft,
    body,
    readingMinutes: estimateReadingMinutes(body),
    searchTitle: toSearchField(parsed.data.title, ...parsed.data.tags),
    searchBody: toSearchField(summary, description, plainBody),
  };
}
