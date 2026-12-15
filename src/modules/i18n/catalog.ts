import { z } from "zod";

import agentEn from "../../../content/i18n/tools/agent.en.json";
import avEn from "../../../content/i18n/tools/av.en.json";
import chatEn from "../../../content/i18n/tools/chat.en.json";
import imageEn from "../../../content/i18n/tools/image.en.json";
import inferenceEn from "../../../content/i18n/tools/inference.en.json";
import modelsEn from "../../../content/i18n/tools/models.en.json";
import ragEn from "../../../content/i18n/tools/rag.en.json";
import resourcesEn from "../../../content/i18n/tools/resources.en.json";
import topicsEn from "../../../content/i18n/topics.en.json";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import type { ToolDetail, ToolListItem } from "@/modules/content/queries";
import { toSearchField } from "@/modules/search/tokenize";

const toolOverlaySchema = z.object({
  tagline: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  bestFor: z.string().trim().min(1),
  highlights: z.array(z.string().trim().min(1)),
  hardwareNote: z.string().trim().min(1).optional(),
  license: z.string().trim().min(1).optional(),
});

const topicOverlaySchema = z.object({
  name: z.string().trim().min(1),
  kicker: z.string().trim().min(1),
  summary: z.string().trim().min(1),
});

export type ToolEnOverlay = z.infer<typeof toolOverlaySchema>;
export type TopicEnOverlay = z.infer<typeof topicOverlaySchema>;

const toolOverlayMapSchema = z.record(z.string(), toolOverlaySchema);
const topicOverlayMapSchema = z.record(z.string(), topicOverlaySchema);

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

const TOPIC_EN_OVERLAYS: Readonly<Record<string, TopicEnOverlay>> =
  topicOverlayMapSchema.parse(topicsEn);

export function getToolEnOverlay(slug: string): ToolEnOverlay | null {
  return TOOL_EN_OVERLAYS[slug] ?? null;
}

export function getTopicEnOverlay(slug: string): TopicEnOverlay | null {
  return TOPIC_EN_OVERLAYS[slug] ?? null;
}

export function listToolEnOverlaySlugs(): string[] {
  return Object.keys(TOOL_EN_OVERLAYS);
}

export function listTopicEnOverlaySlugs(): string[] {
  return Object.keys(TOPIC_EN_OVERLAYS);
}

export function localizeToolListItem<T extends Pick<ToolListItem, "slug" | "tagline" | "license">>(
  item: T,
  locale: Locale = DEFAULT_LOCALE,
): T {
  if (locale === "zh") return item;
  const overlay = TOOL_EN_OVERLAYS[item.slug];
  if (!overlay) return item;
  return {
    ...item,
    tagline: overlay.tagline,
    license: overlay.license ?? item.license,
  };
}

export function localizeToolDetail<
  T extends Pick<
    ToolDetail,
    "slug" | "tagline" | "summary" | "bestFor" | "highlights" | "hardwareNote" | "license"
  >,
>(detail: T, locale: Locale = DEFAULT_LOCALE): T {
  if (locale === "zh") return detail;
  const overlay = TOOL_EN_OVERLAYS[detail.slug];
  if (!overlay) return detail;
  return {
    ...detail,
    tagline: overlay.tagline,
    summary: overlay.summary,
    bestFor: overlay.bestFor,
    highlights: overlay.highlights,
    hardwareNote: overlay.hardwareNote ?? detail.hardwareNote,
    license: overlay.license ?? detail.license,
  };
}

export function localizeTopicName(
  slug: string,
  fallbackName: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (locale === "zh") return fallbackName;
  return TOPIC_EN_OVERLAYS[slug]?.name ?? fallbackName;
}

export function localizeTopicMap(
  topicNames: Record<string, string>,
  locale: Locale = DEFAULT_LOCALE,
): Record<string, string> {
  if (locale === "zh") return topicNames;
  const localized: Record<string, string> = {};
  for (const [slug, fallback] of Object.entries(topicNames)) {
    localized[slug] = localizeTopicName(slug, fallback, "en");
  }
  return localized;
}

export function getToolEnglishSearchFields(
  slug: string,
  name: string,
): { searchTitle: string; searchBody: string } {
  const overlay = TOOL_EN_OVERLAYS[slug];
  if (!overlay) return { searchTitle: "", searchBody: "" };
  return {
    searchTitle: toSearchField(name, overlay.tagline),
    searchBody: toSearchField(
      overlay.summary,
      overlay.bestFor,
      ...overlay.highlights,
      overlay.hardwareNote ?? "",
      overlay.license ?? "",
    ),
  };
}
