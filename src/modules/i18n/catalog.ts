import agentEn from "../../../content/i18n/tools/agent.en.json";
import avEn from "../../../content/i18n/tools/av.en.json";
import chatEn from "../../../content/i18n/tools/chat.en.json";
import imageEn from "../../../content/i18n/tools/image.en.json";
import inferenceEn from "../../../content/i18n/tools/inference.en.json";
import modelsEn from "../../../content/i18n/tools/models.en.json";
import ragEn from "../../../content/i18n/tools/rag.en.json";
import resourcesEn from "../../../content/i18n/tools/resources.en.json";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import type { ToolDetail, ToolListItem } from "@/modules/content/queries";
import { toSearchField } from "@/modules/search/tokenize";

interface ToolEnOverlayText {
  name?: string;
  tagline: string;
  summary: string;
  bestFor: string;
  highlights: string[];
}

interface ToolEnOverlayMeta {
  hardwareNote?: string;
  license?: string;
  docsUrl?: string;
}

export interface ToolEnOverlay extends ToolEnOverlayText, ToolEnOverlayMeta {}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireTrimmedString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid i18n overlay field ${field}: expected string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`Invalid i18n overlay field ${field}: expected non-empty string`);
  }
  return trimmed;
}

function optionalTrimmedString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return requireTrimmedString(value, field);
}

function optionalHttpUrl(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new Error(`Invalid i18n overlay field ${field}: expected URL string`);
  }
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid i18n overlay field ${field}: malformed URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid i18n overlay field ${field}: expected http or https URL`);
  }
  return trimmed;
}

function parseToolOverlay(slug: string, raw: unknown): ToolEnOverlay {
  if (!isPlainObject(raw)) {
    throw new Error(`Invalid i18n overlay for "${slug}": expected object`);
  }
  if (!Array.isArray(raw.highlights)) {
    throw new Error(`Invalid i18n overlay field ${slug}.highlights: expected array`);
  }
  const highlights = raw.highlights.map((item, idx) =>
    requireTrimmedString(item, `${slug}.highlights[${idx}]`),
  );
  const entry: ToolEnOverlay = {
    tagline: requireTrimmedString(raw.tagline, `${slug}.tagline`),
    summary: requireTrimmedString(raw.summary, `${slug}.summary`),
    bestFor: requireTrimmedString(raw.bestFor, `${slug}.bestFor`),
    highlights,
  };
  const name = optionalTrimmedString(raw.name, `${slug}.name`);
  if (name !== undefined) entry.name = name;
  const hardwareNote = optionalTrimmedString(raw.hardwareNote, `${slug}.hardwareNote`);
  if (hardwareNote !== undefined) entry.hardwareNote = hardwareNote;
  const license = optionalTrimmedString(raw.license, `${slug}.license`);
  if (license !== undefined) entry.license = license;
  const docsUrl = optionalHttpUrl(raw.docsUrl, `${slug}.docsUrl`);
  if (docsUrl !== undefined) entry.docsUrl = docsUrl;
  return entry;
}

function parseToolOverlayMap(raw: Record<string, unknown>): Readonly<Record<string, ToolEnOverlay>> {
  const result: Record<string, ToolEnOverlay> = Object.create(null);
  for (const [slug, entry] of Object.entries(raw)) {
    result[slug] = parseToolOverlay(slug, entry);
  }
  return result;
}

const TOOL_EN_OVERLAYS: Readonly<Record<string, ToolEnOverlay>> = parseToolOverlayMap({
  ...agentEn,
  ...avEn,
  ...chatEn,
  ...imageEn,
  ...inferenceEn,
  ...modelsEn,
  ...ragEn,
  ...resourcesEn,
});

export function getToolEnOverlay(slug: string): ToolEnOverlay | null {
  if (!Object.hasOwn(TOOL_EN_OVERLAYS, slug)) return null;
  return TOOL_EN_OVERLAYS[slug] ?? null;
}

export function listToolEnOverlaySlugs(): string[] {
  return Object.keys(TOOL_EN_OVERLAYS);
}

export function localizeToolListItem<
  T extends Pick<ToolListItem, "slug" | "tagline" | "license"> & { name?: string },
>(
  item: T,
  locale: Locale = DEFAULT_LOCALE,
): T {
  if (locale === "zh") return item;
  const overlay = getToolEnOverlay(item.slug);
  if (!overlay) return item;
  return {
    ...item,
    ...(overlay.name !== undefined && "name" in item ? { name: overlay.name } : {}),
    tagline: overlay.tagline,
    license: overlay.license ?? item.license,
  };
}

type ToolDetailIdentityKey = "slug" | "tagline" | "summary" | "bestFor";
type ToolDetailContentKey = "highlights" | "hardwareNote" | "license";
type ToolDetailLocalizedKey = ToolDetailIdentityKey | ToolDetailContentKey;

export function localizeToolDetail<
  T extends Pick<ToolDetail, ToolDetailLocalizedKey> & {
    name?: string;
    docsUrl?: string | null;
  },
>(detail: T, locale: Locale = DEFAULT_LOCALE): T {
  if (locale === "zh") return detail;
  const overlay = getToolEnOverlay(detail.slug);
  if (!overlay) return detail;
  return {
    ...detail,
    ...(overlay.name !== undefined && "name" in detail ? { name: overlay.name } : {}),
    tagline: overlay.tagline,
    summary: overlay.summary,
    bestFor: overlay.bestFor,
    highlights: overlay.highlights,
    hardwareNote: overlay.hardwareNote ?? detail.hardwareNote,
    license: overlay.license ?? detail.license,
    ...(overlay.docsUrl !== undefined && "docsUrl" in detail ? { docsUrl: overlay.docsUrl } : {}),
  };
}

export function getToolEnglishSearchFields(
  slug: string,
  name: string,
): { searchTitle: string; searchBody: string } {
  const overlay = getToolEnOverlay(slug);
  if (!overlay) return { searchTitle: "", searchBody: "" };
  return {
    searchTitle: toSearchField(name, overlay.name ?? "", overlay.tagline),
    searchBody: toSearchField(
      overlay.summary,
      overlay.bestFor,
      ...overlay.highlights,
      overlay.hardwareNote ?? "",
      overlay.license ?? "",
    ),
  };
}
