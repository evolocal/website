import type { FeedItemType } from "@/modules/content/contracts";
import type { sources } from "@/db/schema";

export interface RawEntry {
  externalId: string;
  title: string;
  url: string;
  publishedAt: Date | null;
  content: string;
  author: string | null;
  itemType: FeedItemType;
  extra?: Record<string, unknown>;
}

export type SourceRow = typeof sources.$inferSelect;

export interface AdapterContext {
  now: Date;
  lookbackDays: number;
  signal?: AbortSignal;
}

export interface IngestError {
  source: string;
  message: string;
}

export interface IngestSummary {
  runId: number;
  startedAt: Date;
  finishedAt: Date;
  sourceCount: number;
  sourcesOk: number;
  fetched: number;
  inserted: number;
  duplicates: number;
  pending: number;
  autoApproved: number;
  rejected: number;
  starsRefreshed: number;
  errors: IngestError[];
}
