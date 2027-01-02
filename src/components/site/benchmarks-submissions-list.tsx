"use client";

import { Search } from "lucide-react";
import Link from "next/link";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { handleInteractiveRowKeyDown } from "@/components/site/benchmarks-track-table-cells";
import { Input } from "@/components/ui/forms";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import {
  buildHardwareIndex,
  modelLabel,
  submissionToRow,
  type BenchmarkRow,
} from "@/modules/community/benchmark-rows";
import { CORE_SUITE, isSmokeSuite, SMOKE_SUITE } from "@/modules/community/benchmark-tracks";
import type { PublicBenchmarkSubmission } from "@/modules/community/contracts";
import { matchBlockedRowAdvisory, type ModelSecurityPolicy } from "@/modules/community/model-security";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";
import { OS_OPS_SUITE } from "@/modules/community/os-ops";
import { isDisallowedAgentInteractionRecord, VISION_SUITE } from "@/modules/community/suites";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { clampPage, parseStrictPositiveInt } from "@/modules/content/filters";

export const CANONICAL_SUBMISSION_SUITES = [
  CORE_SUITE,
  VISION_SUITE,
  OS_OPS_SUITE,
  AGENT_INTERACTION_SUITE,
] as const;

export interface SubmissionsQueryState {
  suite: string;
  query: string;
  includeSmoke: boolean;
  page: number;
  pageSize: number;
  before: string | null;
  runKey: string | null;
}

export const DEFAULT_SUBMISSIONS_STATE: SubmissionsQueryState = {
  suite: "all",
  query: "",
  includeSmoke: false,
  page: 1,
  pageSize: DEFAULT_LIST_PAGE_SIZE,
  before: null,
  runKey: null,
};

export function parseSubmissionsState(qs: string): SubmissionsQueryState {
  const params = new URLSearchParams(qs);
  const rawSuite = params.get("suite")?.trim().toLowerCase() || "all";
  const smokeParam = params.get("smoke")?.trim();
  const includeSmoke = smokeParam === "1" || smokeParam === "true" || rawSuite === SMOKE_SUITE;
  const query = params.get("q") ?? "";
  const page = parseStrictPositiveInt(params.get("page")) ?? 1;
  const rawPageSize = parseStrictPositiveInt(params.get("pageSize"), 100);
  const pageSize =
    rawPageSize !== undefined && ALLOWED_PAGE_SIZES.some((s) => s === rawPageSize)
      ? rawPageSize
      : DEFAULT_LIST_PAGE_SIZE;
  const before = params.get("before")?.trim() || null;
  const runKey = params.get("run")?.trim() || null;

  return { suite: rawSuite, query, includeSmoke, page, pageSize, before, runKey };
}

export function serializeSubmissionsState(state: SubmissionsQueryState): string {
  const params = new URLSearchParams();
  if (state.suite !== "all") params.set("suite", state.suite);
  if (state.includeSmoke) params.set("smoke", "1");
  if (state.query.trim()) params.set("q", state.query);
  if (state.pageSize !== DEFAULT_LIST_PAGE_SIZE) params.set("pageSize", String(state.pageSize));
  if (state.before) params.set("before", state.before);
  if (state.runKey) params.set("run", state.runKey);
  if (state.page > 1) params.set("page", String(state.page));
  return params.toString();
}

export function buildEffectiveSubmissionMeta(
  artifactMeta: Readonly<Record<string, CatalogArtifactMeta | undefined>>,
  official: readonly OfficialBenchmarkEntry[],
): Record<string, CatalogArtifactMeta | undefined> {
  const merged: Record<string, CatalogArtifactMeta | undefined> = { ...artifactMeta };
  for (const entry of official) {
    if (merged[entry.artifact_id]) continue;
    merged[entry.artifact_id] = {
      title: entry.model_title,
      quantization: entry.quantization,
      model_publisher: entry.model_publisher,
      artifact_publisher: entry.artifact_publisher,
      ...(entry.base_model ? { base_model: entry.base_model } : {}),
      sources: entry.sources ?? [],
    };
  }
  return merged;
}

export function mapServerSubmissionRows(params: {
  official: readonly OfficialBenchmarkEntry[];
  items: readonly PublicBenchmarkSubmission[];
  meta: Readonly<Record<string, CatalogArtifactMeta | undefined>>;
  activePolicy: ModelSecurityPolicy | null;
}): BenchmarkRow[] {
  const { official, items, meta, activePolicy } = params;
  if (items.length === 0) return [];
  const hwIndex = buildHardwareIndex(official, items, []);
  const out: BenchmarkRow[] = [];
  for (const entry of items) {
    if (
      isDisallowedAgentInteractionRecord({
        suite: entry.suite,
        bundleVersion: entry.bundle_version,
        scenarioId: entry.agent_metrics?.scenario_id,
        completionStatus: entry.agent_metrics?.completion_status,
        passed: entry.passed,
        total: entry.total,
        passRate: entry.pass_rate,
      })
    ) {
      continue;
    }
    const row = submissionToRow(entry, meta[entry.artifact_id], hwIndex);
    if (matchBlockedRowAdvisory(row, activePolicy)) continue;
    out.push(row);
  }
  return out;
}

export function buildFallbackSubmissionRows(params: {
  official: readonly OfficialBenchmarkEntry[];
  submissions: readonly PublicBenchmarkSubmission[];
  meta: Readonly<Record<string, CatalogArtifactMeta | undefined>>;
  activePolicy: ModelSecurityPolicy | null;
  state: SubmissionsQueryState;
  deferredQuery: string;
}): { rows: BenchmarkRow[]; total: number } {
  const { official, submissions, meta, activePolicy, state, deferredQuery } = params;
  const hwIndex = buildHardwareIndex(official, submissions, []);
  const q = deferredQuery.trim().toLowerCase();
  const mapped: BenchmarkRow[] = [];
  for (const entry of submissions) {
    if (
      isDisallowedAgentInteractionRecord({
        suite: entry.suite,
        bundleVersion: entry.bundle_version,
        scenarioId: entry.agent_metrics?.scenario_id,
        completionStatus: entry.agent_metrics?.completion_status,
        passed: entry.passed,
        total: entry.total,
        passRate: entry.pass_rate,
      })
    ) {
      continue;
    }
    if (!state.includeSmoke && isSmokeSuite(entry.suite)) continue;
    if (state.suite !== "all" && entry.suite.toLowerCase() !== state.suite) continue;
    const row = submissionToRow(entry, meta[entry.artifact_id], hwIndex);
    if (matchBlockedRowAdvisory(row, activePolicy)) continue;
    if (q) {
      const matched = [
        modelLabel(row),
        row.artifactId,
        row.hardwareLabel,
        row.engine,
        row.suite,
        row.submitter ?? "",
      ].some((field) => field.toLowerCase().includes(q));
      if (!matched) continue;
    }
    mapped.push(row);
  }
  mapped.sort((a, b) => b.date.localeCompare(a.date));
  const safePage = clampPage(state.page, mapped.length, state.pageSize);
  const start = (safePage - 1) * state.pageSize;
  return {
    rows: mapped.slice(start, start + state.pageSize),
    total: mapped.length,
  };
}

export function BenchmarksSubmissionsControls({
  state,
  suiteOptions,
  onUpdate,
  locale,
}: {
  state: SubmissionsQueryState;
  suiteOptions: readonly string[];
  onUpdate: (patch: Partial<SubmissionsQueryState>) => void;
  locale: Locale;
}) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.submissionsPage;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-y border-rule-strong py-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t.colSuite}
          value={state.suite}
          onChange={(event) => {
            const nextSuite = event.target.value;
            onUpdate({
              suite: nextSuite,
              includeSmoke: nextSuite === SMOKE_SUITE ? true : state.includeSmoke,
              page: 1,
              before: null,
            });
          }}
          className="h-9 max-sm:min-h-11 border border-rule-strong bg-paper px-3 font-mono text-xs text-ink"
        >
          <option value="all">{t.allSuites}</option>
          {suiteOptions.map((suite) => (
            <option key={suite} value={suite}>
              {suite}
            </option>
          ))}
        </select>

        <label className="inline-flex h-9 max-sm:min-h-11 cursor-pointer items-center gap-2 border border-rule-strong px-3 font-mono text-xs leading-4 text-ink-2">
          <input
            type="checkbox"
            checked={state.includeSmoke}
            onChange={(event) => {
              const checked = event.target.checked;
              onUpdate({
                includeSmoke: checked,
                suite: !checked && state.suite === SMOKE_SUITE ? "all" : state.suite,
                page: 1,
                before: null,
              });
            }}
          />
          <span className="optical-trim">{t.includeSmokeLabel}</span>
        </label>
      </div>

      <div className="relative min-w-[220px] flex-1 sm:w-[312px] sm:flex-none">
        <Search
          aria-hidden="true"
          size={14}
          strokeWidth={1.5}
          className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
        />
        <Input
          controlSize="sm"
          type="search"
          value={state.query}
          onChange={(event) =>
            onUpdate({ query: event.target.value, page: 1, before: null })
          }
          placeholder={hub.controls.searchPlaceholder}
          className="h-9 max-sm:min-h-11 border-rule-strong ps-8 pe-3 font-mono text-xs leading-4"
        />
      </div>
    </div>
  );
}

export function BenchmarksSubmissionsList({
  rows,
  dimmed,
  activeRowKey = null,
  onSelectRow,
  onBeforeNavigate,
  locale,
}: {
  rows: readonly BenchmarkRow[];
  dimmed: boolean;
  activeRowKey?: string | null;
  onSelectRow?: (row: BenchmarkRow) => void;
  onBeforeNavigate: (rowKey: string) => void;
  locale: Locale;
}) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.submissionsPage;
  const cellsT = getBenchmarksMessages(locale).cells;
  const interactive = Boolean(onSelectRow);

  return (
    <div className={cn(dimmed && "pointer-events-none opacity-60 transition-opacity")}>
      <ScrollArea axis="x" stickyHorizontal className="hidden md:block">
        <table className="w-full border-collapse border-y border-ink text-start text-sm">
          <thead>
            <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.08em] text-ink-3">
              <th className="w-28 py-inset-row-y ps-1 pe-3 text-start font-normal">{t.colDate}</th>
              <th className="w-36 py-inset-row-y pe-3 text-start font-normal">{t.colSuite}</th>
              <th className="min-w-[200px] py-inset-row-y pe-4 text-start font-normal">{t.colModel}</th>
              <th className="min-w-[180px] py-inset-row-y pe-4 text-start font-normal">{t.colEnv}</th>
              <th className="w-36 py-inset-row-y pe-4 text-end font-normal">{t.colMetrics}</th>
              <th className="w-36 py-inset-row-y pe-1 text-end font-normal">{t.colSubmitter}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const title = modelLabel(row);
              const isSelected = activeRowKey === row.key;
              return (
                <tr
                  key={row.key}
                  data-submission-row={row.key}
                  data-selected={isSelected ? "true" : undefined}
                  tabIndex={interactive ? 0 : undefined}
                  onClick={onSelectRow ? () => onSelectRow(row) : undefined}
                  onKeyDown={
                    onSelectRow
                      ? (event) => handleInteractiveRowKeyDown(event, row, onSelectRow)
                      : undefined
                  }
                  className={cn(
                    "border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover",
                    interactive &&
                      "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
                    isSelected && "bg-surface-selected",
                  )}
                >
                  <td className="py-3 ps-1 pe-3 align-middle font-mono text-xs whitespace-nowrap tabular-nums text-ink-3">
                    {row.date.slice(0, 10)}
                  </td>
                  <td className="py-3 pe-3 align-middle font-mono text-xs">
                    <span className="inline-flex h-5 items-center border border-rule bg-surface-subtle px-2 py-0 leading-4 text-ink-2">
                      <span className="optical-trim">{row.suite}</span>
                    </span>
                  </td>
                  <td className="py-3 pe-4 align-middle" title={row.artifactId}>
                    <span className="text-sm text-ink">{title}</span>
                    {row.meta?.quantization && (
                      <span className="ms-2 font-mono text-[11px] text-ink-3">
                        {row.meta.quantization}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pe-4 align-middle font-mono text-xs text-ink-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <span>{formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}</span>
                        <span aria-hidden="true" className="text-ink-3">·</span>
                        <EngineInline engine={row.engine} />
                      </span>
                      <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                    </div>
                  </td>
                  <td className="py-3 pe-4 text-end align-middle font-mono text-xs whitespace-nowrap tabular-nums text-ink">
                    <span>{row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}</span>
                    <span className="mx-1 text-ink-3">·</span>
                    <span>{row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}</span>
                  </td>
                  <td
                    className="py-3 pe-1 text-end align-middle font-mono text-xs"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {row.submitter ? (
                      <Link
                        href={asRoute(
                          localizePath(`/u?login=${encodeURIComponent(row.submitter)}`, locale),
                        )}
                        onClick={() => onBeforeNavigate(row.key)}
                        className="text-seal no-underline hover:underline"
                      >
                        @{row.submitter}
                      </Link>
                    ) : (
                      <span className="text-ink-3">{cellsT.anonymousContributor}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollArea>

      <ul className="divide-y divide-rule border-y border-ink md:hidden">
        {rows.map((row) => {
          const title = modelLabel(row);
          const isSelected = activeRowKey === row.key;
          return (
            <li
              key={row.key}
              data-submission-row={row.key}
              data-selected={isSelected ? "true" : undefined}
              tabIndex={interactive ? 0 : undefined}
              onClick={onSelectRow ? () => onSelectRow(row) : undefined}
              onKeyDown={
                onSelectRow
                  ? (event) => handleInteractiveRowKeyDown(event, row, onSelectRow)
                  : undefined
              }
              className={cn(
                "space-y-2 py-3",
                interactive &&
                  "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink",
                isSelected && "bg-surface-selected",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className="inline-flex min-h-11 items-center text-sm text-ink"
                    title={row.artifactId}
                  >
                    <span className="truncate">{title}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-3">
                    <span className="border border-rule bg-surface-subtle px-2 py-0 text-ink-2">
                      {row.suite}
                    </span>
                    {row.meta?.quantization && <span>{row.meta.quantization}</span>}
                    <span className="tabular-nums">{row.date.slice(0, 10)}</span>
                  </div>
                </div>
                <div className="shrink-0 text-end font-mono text-xs tabular-nums text-ink">
                  <div>{row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}</div>
                  <div className="mt-1 text-ink-2">
                    {row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
                    <span className="truncate">
                      {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}
                    </span>
                    <span aria-hidden="true" className="text-ink-3">·</span>
                    <EngineInline engine={row.engine} />
                  </span>
                  <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
                </div>
                <span onClick={(event) => event.stopPropagation()}>
                  {row.submitter ? (
                    <Link
                      href={asRoute(
                        localizePath(`/u?login=${encodeURIComponent(row.submitter)}`, locale),
                      )}
                      onClick={() => onBeforeNavigate(row.key)}
                      className="inline-flex min-h-11 items-center text-seal no-underline hover:underline"
                    >
                      @{row.submitter}
                    </Link>
                  ) : (
                    <span className="text-ink-3">{cellsT.anonymousContributor}</span>
                  )}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
