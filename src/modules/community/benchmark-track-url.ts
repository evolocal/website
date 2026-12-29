import {
  MEMORY_BUCKETS,
  type HardwareMemoryBucket,
} from "@/modules/community/benchmark-hardware-taxonomy";
import {
  BENCHMARK_TRACK_SPECS,
  PROVENANCE_SCOPES,
  TRACK_VIEW_MODES,
  type ProvenanceScope,
  type ScoredTrackSlug,
  type TrackViewMode,
} from "@/modules/community/benchmark-tracks";
import type {
  PlatformFilter,
  ReasoningFilter,
  SortDir,
  SortKey,
  TuningFilter,
} from "@/modules/community/benchmark-types";

export interface TrackViewState {
  source: ProvenanceScope;
  hardware: string;
  memoryBucket: HardwareMemoryBucket;
  view: TrackViewMode;
  query: string;
  engine: string;
  quant: string;
  platform: PlatformFilter;
  reasoning: ReasoningFilter;
  tuning: TuningFilter;
  agent: string;
  contextTier: string;
  sort: SortKey;
  dir: SortDir;
  runKey: string | null;
}

const PLATFORMS: readonly PlatformFilter[] = ["all", "huggingface", "modelscope"];
const REASONINGS: readonly ReasoningFilter[] = ["all", "off", "on"];
const TUNINGS: readonly TuningFilter[] = ["all", "tuned", "exact"];
const DIRS: readonly SortDir[] = ["desc", "asc"];

function pick<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  if (!raw) return fallback;
  return allowed.find((item) => item === raw) ?? fallback;
}

export function defaultTrackViewState(track: ScoredTrackSlug): TrackViewState {
  const spec = BENCHMARK_TRACK_SPECS[track];
  return {
    source: "unified",
    hardware: "all",
    memoryBucket: "all",
    view: "table",
    query: "",
    engine: "all",
    quant: "all",
    platform: "all",
    reasoning: "all",
    tuning: "all",
    agent: "all",
    contextTier: "all",
    sort: spec.defaultSort,
    dir: "desc",
    runKey: null,
  };
}

export function parseTrackViewState(track: ScoredTrackSlug, queryString: string): TrackViewState {
  const spec = BENCHMARK_TRACK_SPECS[track];
  const d = defaultTrackViewState(track);
  const params = new URLSearchParams(queryString);
  const rawView = pick(params.get("view"), TRACK_VIEW_MODES, d.view);
  const view = spec.supportedViews.includes(rawView) ? rawView : d.view;
  const rawSort = params.get("sort")?.trim() ?? null;
  const sort = pick(rawSort, spec.sortKeys, d.sort);
  const rawCtx = params.get("ctx")?.trim() ?? "";
  const contextTier = /^[1-9]\d*$/.test(rawCtx) ? rawCtx : d.contextTier;
  const rawRun = params.get("run")?.trim() ?? "";
  return {
    source: pick(params.get("source"), PROVENANCE_SCOPES, d.source),
    hardware: params.get("hw")?.trim().toLowerCase() || d.hardware,
    memoryBucket: pick(params.get("mem"), MEMORY_BUCKETS, d.memoryBucket),
    view,
    query: params.get("q") ?? d.query,
    engine: params.get("engine")?.trim().toLowerCase() || d.engine,
    quant: params.get("quant")?.trim().toLowerCase() || d.quant,
    platform: pick(params.get("platform"), PLATFORMS, d.platform),
    reasoning: pick(params.get("reasoning"), REASONINGS, d.reasoning),
    tuning: pick(params.get("tuning"), TUNINGS, d.tuning),
    agent: params.get("agent")?.trim().toLowerCase() || d.agent,
    contextTier,
    sort,
    dir: pick(params.get("dir"), DIRS, d.dir),
    runKey: rawRun || null,
  };
}

export function serializeTrackViewState(track: ScoredTrackSlug, state: TrackViewState): string {
  const d = defaultTrackViewState(track);
  const params = new URLSearchParams();
  if (state.source !== d.source) params.set("source", state.source);
  if (state.hardware !== d.hardware) params.set("hw", state.hardware);
  if (state.memoryBucket !== d.memoryBucket) params.set("mem", state.memoryBucket);
  if (state.view !== d.view) params.set("view", state.view);
  if (state.query.trim() !== "") params.set("q", state.query);
  if (state.engine !== d.engine) params.set("engine", state.engine);
  if (state.quant !== d.quant) params.set("quant", state.quant);
  if (state.platform !== d.platform) params.set("platform", state.platform);
  if (state.reasoning !== d.reasoning) params.set("reasoning", state.reasoning);
  if (state.tuning !== d.tuning) params.set("tuning", state.tuning);
  if (state.agent !== d.agent) params.set("agent", state.agent);
  if (state.contextTier !== d.contextTier) params.set("ctx", state.contextTier);
  if (state.sort !== d.sort) params.set("sort", state.sort);
  if (state.dir !== d.dir) params.set("dir", state.dir);
  if (state.runKey) params.set("run", state.runKey);
  return params.toString();
}

export function hasActiveTrackFilters(track: ScoredTrackSlug, state: TrackViewState): boolean {
  const d = defaultTrackViewState(track);
  return (
    state.hardware !== d.hardware ||
    state.memoryBucket !== d.memoryBucket ||
    state.query.trim() !== "" ||
    state.engine !== d.engine ||
    state.quant !== d.quant ||
    state.platform !== d.platform ||
    state.reasoning !== d.reasoning ||
    state.tuning !== d.tuning ||
    state.agent !== d.agent ||
    state.contextTier !== d.contextTier
  );
}
