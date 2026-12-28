import { z } from "zod";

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
import { httpUrlField } from "@/modules/content/schemas";
import { toSearchField } from "@/modules/search/tokenize";

const toolOverlaySchema = z.object({
  name: z.string().trim().min(1).optional(),
  tagline: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  bestFor: z.string().trim().min(1),
  highlights: z.array(z.string().trim().min(1)),
  hardwareNote: z.string().trim().min(1).optional(),
  license: z.string().trim().min(1).optional(),
  docsUrl: httpUrlField.optional(),
});

export type ToolEnOverlay = z.infer<typeof toolOverlaySchema>;

const toolOverlayMapSchema = z.record(z.string(), toolOverlaySchema);

const TOOL_EN_OVERLAYS: Readonly<Record<string, ToolEnOverlay>> = toolOverlayMapSchema.parse({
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
