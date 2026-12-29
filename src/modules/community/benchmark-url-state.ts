import {
  AGENT_INTERACTION_SUITE,
  AGENT_SORT_KEYS,
  isAgentSortKey,
} from "@/modules/community/agent-interaction";
import type {
  BenchmarkFilters,
  BenchmarkTab,
  PlatformFilter,
  ReasoningFilter,
  SortDir,
  SortKey,
  TuningFilter,
} from "@/modules/community/benchmark-rows";
import type { GroupBy } from "@/modules/community/benchmark-dimensions";
import { OS_OPS_KEYS, OS_OPS_SUITE, isOsOpsSortKey } from "@/modules/community/os-ops";
import { VISION_CATEGORY_KEYS, isVisionSortKey } from "@/modules/community/benchmark-tracks";
import { VISION_SUITE } from "@/modules/community/suites";

export interface BenchmarkViewState extends BenchmarkFilters {
  tab: BenchmarkTab;
  group: GroupBy;
  sort: SortKey;
  dir: SortDir;
}

export const DEFAULT_VIEW_STATE: BenchmarkViewState = {
  tab: "official",
  query: "",
  hardware: "all",
  platform: "all",
  reasoning: "all",
  tuning: "all",
  engine: "all",
  quant: "all",
  suite: "all",
  agent: "all",
  contextTier: "all",
  group: "auto",
  sort: "pass_rate",
  dir: "desc",
};

const TABS: readonly BenchmarkTab[] = ["official", "aggregates", "submissions"];
const PLATFORMS: readonly PlatformFilter[] = ["all", "huggingface", "modelscope"];
const REASONING: readonly ReasoningFilter[] = ["all", "off", "on"];
const TUNINGS: readonly TuningFilter[] = ["all", "tuned", "exact"];
const SORT_KEYS: readonly SortKey[] = [
  "pass_rate",
  "speed",
  "tuning_gain",
  "memory",
  "latency",
  "date",
  ...OS_OPS_KEYS,
  ...VISION_CATEGORY_KEYS,
  ...AGENT_SORT_KEYS,
];
const GROUPS: readonly GroupBy[] = ["auto", "model", "hardware", "engine", "quant", "none"];
const SORT_DIRS: readonly SortDir[] = ["desc", "asc"];

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  if (value === null) return fallback;
  return allowed.find((item) => item === value) ?? fallback;
}

export function parseHashTab(hash?: string): BenchmarkTab | null {
  if (!hash) return null;
  const cleaned = hash.replace(/^#/, "").trim().toLowerCase();
  if (!cleaned) return null;
  const tabValue = cleaned.startsWith("tab=") ? (cleaned.slice(4).split("&")[0] ?? "") : cleaned;
  const stripped = tabValue.replace(/^benchmarks-(?:tab|panel)-/, "");
  return TABS.find((item) => item === stripped) ?? null;
}

export function parseViewState(queryString: string, hash?: string): BenchmarkViewState {
  const params = new URLSearchParams(queryString);
  const d = DEFAULT_VIEW_STATE;
  const rawTab = params.get("tab");
  const matchedTab = rawTab !== null ? TABS.find((item) => item === rawTab) : undefined;
  const tab = matchedTab !== undefined ? matchedTab : (parseHashTab(hash) ?? d.tab);
  const suite = params.get("suite")?.trim().toLowerCase() || d.suite;
  const rawSort = pick(params.get("sort"), SORT_KEYS, d.sort);
  const incompatibleSort =
    (suite !== OS_OPS_SUITE && isOsOpsSortKey(rawSort)) ||
    (suite !== VISION_SUITE && isVisionSortKey(rawSort)) ||
    (suite !== AGENT_INTERACTION_SUITE && isAgentSortKey(rawSort));
  const sort = incompatibleSort ? d.sort : rawSort;
  const dir = incompatibleSort ? d.dir : pick(params.get("dir"), SORT_DIRS, d.dir);
  const rawCtx = params.get("ctx")?.trim() ?? "";
  const contextTier = /^[1-9]\d*$/.test(rawCtx) ? rawCtx : d.contextTier;
  return {
    tab,
    query: params.get("q") ?? d.query,
    hardware: params.get("hw")?.trim().toLowerCase() || d.hardware,
    platform: pick(params.get("platform"), PLATFORMS, d.platform),
    reasoning: pick(params.get("reasoning"), REASONING, d.reasoning),
    tuning: pick(params.get("tuning"), TUNINGS, d.tuning),
    engine: params.get("engine")?.trim().toLowerCase() || d.engine,
    quant: params.get("quant")?.trim().toLowerCase() || d.quant,
    suite,
    agent: params.get("agent")?.trim().toLowerCase() || d.agent,
    contextTier,
    group: pick(params.get("group"), GROUPS, d.group),
    sort,
    dir,
  };
}

export function serializeViewState(state: BenchmarkViewState): string {
  const d = DEFAULT_VIEW_STATE;
  const params = new URLSearchParams();
  if (state.tab !== d.tab) params.set("tab", state.tab);
  if (state.query.trim() !== "") params.set("q", state.query);
  if (state.hardware !== d.hardware) params.set("hw", state.hardware);
  if (state.platform !== d.platform) params.set("platform", state.platform);
  if (state.reasoning !== d.reasoning) params.set("reasoning", state.reasoning);
  if (state.tuning !== d.tuning) params.set("tuning", state.tuning);
  if (state.engine !== d.engine) params.set("engine", state.engine);
  if (state.quant !== d.quant) params.set("quant", state.quant);
  if (state.suite !== d.suite) params.set("suite", state.suite);
  if (state.agent !== d.agent) params.set("agent", state.agent);
  if (state.contextTier !== d.contextTier) params.set("ctx", state.contextTier);
  if (state.group !== d.group) params.set("group", state.group);
  if (state.sort !== d.sort) params.set("sort", state.sort);
  if (state.dir !== d.dir) params.set("dir", state.dir);
  return params.toString();
}

export function resolveSerializedHash(state: BenchmarkViewState, currentHash?: string): string {
  if (!currentHash) return "";
  const hashTab = parseHashTab(currentHash);
  if (hashTab !== null && hashTab !== state.tab) return "";
  return currentHash;
}

export function buildViewStateUrl(
  pathname: string,
  state: BenchmarkViewState,
  currentHash?: string,
): string {
  const qs = serializeViewState(state);
  const hash = resolveSerializedHash(state, currentHash);
  return `${pathname}${qs ? `?${qs}` : ""}${hash}`;
}

export function hasActiveFilters(state: BenchmarkViewState): boolean {
  const d = DEFAULT_VIEW_STATE;
  return (
    state.query.trim() !== "" ||
    state.hardware !== d.hardware ||
    state.platform !== d.platform ||
    state.reasoning !== d.reasoning ||
    state.tuning !== d.tuning ||
    state.engine !== d.engine ||
    state.quant !== d.quant ||
    state.suite !== d.suite ||
    state.agent !== d.agent ||
    state.contextTier !== d.contextTier
  );
}

export function clearedFilters(): BenchmarkFilters {
  const d = DEFAULT_VIEW_STATE;
  return {
    query: d.query,
    hardware: d.hardware,
    platform: d.platform,
    reasoning: d.reasoning,
    tuning: d.tuning,
    engine: d.engine,
    quant: d.quant,
    suite: d.suite,
    agent: d.agent,
    contextTier: d.contextTier,
  };
}

export function applyViewStatePatch(
  prev: BenchmarkViewState,
  patch: Partial<BenchmarkViewState>,
): BenchmarkViewState {
  const next: BenchmarkViewState = { ...prev, ...patch };
  if (patch.suite !== undefined && patch.sort === undefined) {
    if (
      (next.suite !== OS_OPS_SUITE && isOsOpsSortKey(next.sort)) ||
      (next.suite !== VISION_SUITE && isVisionSortKey(next.sort)) ||
      (next.suite !== AGENT_INTERACTION_SUITE && isAgentSortKey(next.sort))
    ) {
      next.sort = DEFAULT_VIEW_STATE.sort;
      next.dir = DEFAULT_VIEW_STATE.dir;
    }
  }
  return next;
}
