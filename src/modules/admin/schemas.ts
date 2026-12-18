import { z } from "zod";

import {
  FEED_ITEM_TYPES,
  SOURCE_TRUST_LEVELS,
  SOURCE_TYPES,
} from "@/modules/content/contracts";
import { httpUrlField, toolInputSchema } from "@/modules/content/schemas";

export { toolInputSchema };

export const sourceInputSchema = z
  .object({
    name: z.string().trim().min(1, "请填写名称").max(60),
    type: z.enum(SOURCE_TYPES),
    url: httpUrlField.optional(),
    query: z.string().trim().max(200).optional(),
    homeUrl: httpUrlField.optional(),
    trust: z.enum(SOURCE_TRUST_LEVELS),
    autoApprove: z.boolean(),
    enabled: z.boolean(),
    minScore: z.coerce.number<number>().int().min(0).max(20).optional(),
    note: z.string().trim().max(200).optional(),
  })
  .refine((value) => (value.type === "hn_query" || value.type === "arxiv_query" ? !!value.query : !!value.url), {
    error: "订阅类来源需要地址，检索类来源需要检索词",
    path: ["url"],
  });

export const feedItemEditSchema = z.object({
  titleZh: z.string().trim().max(200).optional(),
  summaryZh: z.string().trim().max(500).optional(),
  url: httpUrlField,
  itemType: z.enum(FEED_ITEM_TYPES),
  isFeatured: z.boolean(),
});

export const loginSchema = z.object({
  email: z.email({ error: "请填写有效的邮箱地址" }),
  password: z.string().min(1, "请填写密码"),
});

export type FieldErrors = Record<string, string[]>;

export interface ActionState {
  ok: boolean;
  error: string | null;
  message?: string;
  fieldErrors?: FieldErrors;
}

export const successState: ActionState = { ok: true, error: null, fieldErrors: {} };

export const savedState: ActionState = { ok: true, error: null, message: "已保存，访客看到的页面会随即更新。", fieldErrors: {} };

export function failureState(error: string, fieldErrors?: FieldErrors): ActionState {
  return { ok: false, error, fieldErrors };
}

export function fieldErrorsOf(error: z.ZodError): FieldErrors {
  return error.issues.reduce<Record<string, string[]>>((acc, issue) => {
    const key = issue.path.length === 0 ? "highlights" : issue.path.map(String).join(".");
    (acc[key] ??= []).push(issue.message);
    return acc;
  }, {});
}

const str = (value: FormDataEntryValue | null) => (typeof value === "string" ? value : "");

const checked = (formData: FormData, key: string) => formData.get(key) !== null;

const optionalText = (formData: FormData, key: string) => str(formData.get(key)).trim() || undefined;

const lines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export function toolInputFromForm(formData: FormData): unknown {
  return {
    slug: str(formData.get("slug")).trim(),
    name: str(formData.get("name")).trim(),
    tagline: str(formData.get("tagline")),
    summary: str(formData.get("summary")),
    bestFor: str(formData.get("bestFor")),
    highlights: lines(str(formData.get("highlights"))),
    category: str(formData.get("category")),
    platforms: formData.getAll("platforms").map(str),
    license: str(formData.get("license")).trim(),
    isOpenSource: checked(formData, "isOpenSource"),
    pricing: str(formData.get("pricing")),
    hardware: str(formData.get("hardware")),
    hardwareNote: optionalText(formData, "hardwareNote"),
    websiteUrl: str(formData.get("websiteUrl")).trim(),
    repoUrl: optionalText(formData, "repoUrl"),
    docsUrl: optionalText(formData, "docsUrl"),
    featured: checked(formData, "featured"),
    published: checked(formData, "published"),
  };
}

export function sourceInputFromForm(formData: FormData): unknown {
  return {
    name: str(formData.get("name")).trim(),
    type: str(formData.get("type")),
    url: optionalText(formData, "url"),
    query: optionalText(formData, "query"),
    homeUrl: optionalText(formData, "homeUrl"),
    trust: str(formData.get("trust")),
    autoApprove: checked(formData, "autoApprove"),
    enabled: checked(formData, "enabled"),
    minScore: optionalText(formData, "minScore"),
    note: optionalText(formData, "note"),
  };
}

export function feedItemEditFromForm(formData: FormData): unknown {
  return {
    titleZh: optionalText(formData, "titleZh"),
    summaryZh: optionalText(formData, "summaryZh"),
    url: str(formData.get("url")).trim(),
    itemType: str(formData.get("itemType")),
    isFeatured: checked(formData, "isFeatured"),
  };
}
