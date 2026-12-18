import { z } from "zod";

import { SOURCE_TRUST_LEVELS, SOURCE_TYPES } from "./contracts";
import { httpUrlField, toolInputSchema } from "./schemas";

const githubRepo = httpUrlField.refine(
  (value) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(value),
  "仓库地址应形如 https://github.com/owner/repo",
);

export const seedToolSchema = toolInputSchema.extend({
  repoUrl: githubRepo.optional(),
  verifiedAt: z.iso.date(),
  evidence: z.array(httpUrlField).default([]),
});

export const seedToolsFileSchema = z.object({
  tools: z.array(seedToolSchema),
});

export const seedSourceSchema = z.object({
  name: z.string().trim().min(1).max(60),
  type: z.enum(SOURCE_TYPES),
  url: httpUrlField.optional(),
  query: z.string().trim().max(200).optional(),
  homeUrl: httpUrlField.optional(),
  trust: z.enum(SOURCE_TRUST_LEVELS),
  autoApprove: z.boolean().default(false),
  minScore: z.number().int().min(0).max(20).optional(),
  note: z.string().trim().max(200).optional(),
});
export type SeedSource = z.infer<typeof seedSourceSchema>;

export const seedSourcesFileSchema = z.object({
  sources: z.array(seedSourceSchema),
});
