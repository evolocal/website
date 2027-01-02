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
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { parseStrictPositiveInt } from "@/modules/content/filters";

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
  scenario: string;
  sort: SortKey;
  dir: SortDir;
  page: number;
  pageSize: number;
  runKey: string | null;
}

const PLATFORMS: readonly PlatformFilter[] = ["all", "huggingface", "modelscope"];
const REASONINGS: readonly ReasoningFilter[] = ["all", "off", "on"];
const TUNINGS: readonly TuningFilter[] = ["all", "tuned", "exact"];
const DIRS: readonly SortDir[] = ["desc", "asc"];

const RESET_PAGE_KEYS: readonly (keyof TrackViewState)[] = [
  "source",
  "hardware",
  "memoryBucket",
  "view",
  "query",
  "engine",
  "quant",
  "platform",
  "reasoning",
  "tuning",
  "agent",
  "contextTier",
  "scenario",
  "sort",
  "dir",
  "pageSize",
];

function pick<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  if (!raw) return fallback;
  return allowed.find((item) => item === raw) ?? fallback;
}

function pickPageSize(raw: string | null, fallback: number): number {
  const parsed = parseStrictPositiveInt(raw, 100);
  if (parsed === undefined) return fallback;
  return ALLOWED_PAGE_SIZES.some((size) => size === parsed) ? parsed : fallback;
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
    scenario: "all",
    sort: spec.defaultSort,
    dir: "desc",
    page: 1,
    pageSize: DEFAULT_LIST_PAGE_SIZE,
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
  const rawScenario = params.get("scenario")?.trim().toLowerCase() ?? "";
  const scenario = /^[a-z0-9][a-z0-9._-]{0,127}$/.test(rawScenario) ? rawScenario : d.scenario;
  const rawRun = params.get("run")?.trim() ?? "";
  const page = parseStrictPositiveInt(params.get("page")) ?? d.page;
  const pageSize = pickPageSize(params.get("pageSize"), d.pageSize);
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
    scenario,
    sort,
    dir: pick(params.get("dir"), DIRS, d.dir),
    page,
    pageSize,
    runKey: rawRun || null,
  };
}

export function applyTrackViewPatch(
  prev: TrackViewState,
  patch: Partial<TrackViewState>,
): TrackViewState {
  const next: TrackViewState = { ...prev, ...patch };
  if (patch.page === undefined) {
    const shouldReset = RESET_PAGE_KEYS.some(
      (key) => patch[key] !== undefined && patch[key] !== prev[key],
    );
    if (shouldReset) {
      next.page = 1;
    }
  }
  return next;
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
  if (state.scenario !== d.scenario) params.set("scenario", state.scenario);
  if (state.sort !== d.sort) params.set("sort", state.sort);
  if (state.dir !== d.dir) params.set("dir", state.dir);
  if (state.pageSize !== d.pageSize && ALLOWED_PAGE_SIZES.some((s) => s === state.pageSize)) {
    params.set("pageSize", String(state.pageSize));
  }
  if (state.page > 1) params.set("page", String(state.page));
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
    state.contextTier !== d.contextTier ||
    state.scenario !== d.scenario
  );
}
