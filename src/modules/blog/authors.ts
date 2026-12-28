import { z } from "zod";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

import rawAuthorsData from "../../../content/blog/authors.json";

const httpUrlSchema = z
  .string()
  .trim()
  .url("链接格式不合法")
  .refine((value) => /^https?:\/\//i.test(value), "链接必须使用 http 或 https 协议");

const authorSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  role: z.string().trim().min(1).max(80).optional(),
  roleEn: z.string().trim().min(1).max(80).optional(),
  bio: z.string().trim().min(1).max(320),
  bioEn: z.string().trim().min(1).max(320).optional(),
  github: httpUrlSchema.optional(),
  x: httpUrlSchema.optional(),
  website: httpUrlSchema.optional(),
});

const authorsFileSchema = z.object({
  authors: z.array(authorSchema),
});

export type RawBlogAuthor = z.infer<typeof authorSchema>;

interface BlogAuthorIdentity {
  id: string;
  name: string;
  role?: string;
  bio: string;
}

interface BlogAuthorLinks {
  github?: string;
  x?: string;
  website?: string;
}

export type BlogAuthor = BlogAuthorIdentity & BlogAuthorLinks;

const parsedAuthors = authorsFileSchema.parse(rawAuthorsData).authors;

const AUTHOR_INDEX = new Map<string, RawBlogAuthor>();
for (const author of parsedAuthors) {
  AUTHOR_INDEX.set(author.id.toLowerCase(), author);
  AUTHOR_INDEX.set(author.name.toLowerCase(), author);
}

function localizeAuthor(author: RawBlogAuthor, locale: Locale): BlogAuthor {
  return {
    id: author.id,
    name: author.name,
    role: locale === "zh" ? author.role : author.roleEn ?? author.role,
    bio: locale === "zh" ? author.bio : author.bioEn ?? author.bio,
    github: author.github,
    x: author.x,
    website: author.website,
  };
}

export function listBlogAuthors(locale: Locale = DEFAULT_LOCALE): readonly BlogAuthor[] {
  return parsedAuthors.map((author) => localizeAuthor(author, locale));
}

export function getBlogAuthor(idOrName: string, locale: Locale = DEFAULT_LOCALE): BlogAuthor | null {
  const key = idOrName.trim().toLowerCase();
  if (!key) return null;
  const raw = AUTHOR_INDEX.get(key);
  return raw ? localizeAuthor(raw, locale) : null;
}

export function formatSocialHandle(url: string): string {
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split("/").filter(Boolean)[0];
    if (segment) {
      return `@${segment.replace(/^@/, "")}`;
    }
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
