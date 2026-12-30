import { z } from "zod";

import { HARDWARE_TIERS, PLATFORMS, PRICING_MODELS, TOOL_CATEGORY_IDS } from "./contracts";

export const slugField = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "只允许小写字母、数字和连字符");

export const httpUrlField = z.url({ protocol: /^https?$/, error: "请填写完整的 http 或 https 地址" });

export const toolInputSchema = z.object({
  slug: slugField,
  name: z.string().trim().min(1, "请填写名称").max(60),
  tagline: z.string().trim().min(6, "定位语太短").max(40, "定位语请压到 40 字以内"),
  summary: z.string().trim().min(40, "简介至少 40 字").max(220, "简介请压到 220 字以内"),
  bestFor: z.string().trim().min(4, "请填写适合谁").max(60),
  highlights: z.array(z.string().trim().min(4).max(50)).length(3, "亮点恰好写三条，每行一条"),
  category: z.enum(TOOL_CATEGORY_IDS),
  platforms: z
    .array(z.enum(PLATFORMS))
    .min(1, "至少选一个平台")
    .transform((items) => [...new Set(items)]),
  license: z.string().trim().min(1, "请填写许可证").max(40),
  isOpenSource: z.boolean(),
  pricing: z.enum(PRICING_MODELS),
  hardware: z.enum(HARDWARE_TIERS),
  hardwareNote: z.string().trim().max(120).optional(),
  websiteUrl: httpUrlField,
  repoUrl: httpUrlField.optional(),
  docsUrl: httpUrlField.optional(),
  featured: z.boolean().default(false),
  published: z.boolean().default(true),
});
export type ToolInput = z.infer<typeof toolInputSchema>;
