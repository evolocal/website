import { z } from "zod";

import type {
  RemoteEdgeFunction,
  SeedSourceComparable,
  SeedToolComparable,
} from "./supabase-sync";

const remoteEdgeFunctionSchema = z.object({
  slug: z.string().min(1),
  status: z.string(),
  verify_jwt: z.boolean(),
  updated_at: z.union([z.number(), z.string()]),
  version: z.number().optional(),
});

const remoteEdgeFunctionsSchema = z.array(remoteEdgeFunctionSchema);

export const dbMigrationRowSchema = z.object({
  hash: z.string(),
});

const dbToolRowSchema = z.object({
  slug: z.string(),
  name: z.string(),
  tagline: z.string(),
  summary: z.string(),
  best_for: z.string(),
  highlights: z.array(z.string()).nullable().optional(),
  category: z.string(),
  platforms: z.array(z.string()).nullable().optional(),
  license: z.string(),
  is_open_source: z.boolean(),
  pricing: z.string(),
  hardware: z.string(),
  hardware_note: z.string().nullable(),
  website_url: z.string(),
  repo_url: z.string().nullable(),
  repo_full_name: z.string().nullable(),
  docs_url: z.string().nullable(),
  featured: z.boolean(),
  published: z.boolean(),
  verified_at: z.union([z.date(), z.string(), z.null()]),
});

const dbSourceRowSchema = z.object({
  name: z.string().optional(),
  type: z.string(),
  url: z.string().nullable(),
  query: z.string().nullable(),
});

function normalizeRemoteTimestampMs(raw: number | string): number {
  if (typeof raw === "number") return raw;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function parseRemoteEdgeFunctions(raw: unknown): RemoteEdgeFunction[] {
  const parsed = remoteEdgeFunctionsSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Unexpected Supabase Management API response shape: ${detail}`);
  }
  return parsed.data.map((fn) => ({
    slug: fn.slug,
    status: fn.status,
    verify_jwt: fn.verify_jwt,
    updated_at: normalizeRemoteTimestampMs(fn.updated_at),
    version: fn.version,
  }));
}

export function parseDbToolRow(row: unknown): SeedToolComparable {
  const parsed = dbToolRowSchema.parse(row);
  return {
    slug: parsed.slug,
    name: parsed.name,
    tagline: parsed.tagline,
    summary: parsed.summary,
    bestFor: parsed.best_for,
    highlights: parsed.highlights ?? [],
    category: parsed.category,
    platforms: parsed.platforms ?? [],
    license: parsed.license,
    isOpenSource: parsed.is_open_source,
    pricing: parsed.pricing,
    hardware: parsed.hardware,
    hardwareNote: parsed.hardware_note,
    websiteUrl: parsed.website_url,
    repoUrl: parsed.repo_url,
    repoFullName: parsed.repo_full_name,
    docsUrl: parsed.docs_url,
    featured: parsed.featured,
    published: parsed.published,
    verifiedAt: parsed.verified_at,
  };
}

export function parseDbSourceRow(row: unknown): SeedSourceComparable {
  return dbSourceRowSchema.parse(row);
}
