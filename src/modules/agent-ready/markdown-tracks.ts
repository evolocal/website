import type { Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import {
  BENCHMARK_TRACK_SPECS,
  SCORED_TRACK_SLUGS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";

import { AGENT_SEARCH_META_TAGS, normalizeSiteUrl } from "./constants";
import { formatGiB, formatPercent, formatTps } from "./llms";
import type { AgentSiteSnapshot } from "./types";

function trackFrontmatter(params: {
  title: string;
  description: string;
  url: string;
  locale: Locale;
  siteUrl: string;
  updatedAt?: string;
}): string {
  const agent = AGENT_SEARCH_META_TAGS(params.siteUrl);
  const lang = params.locale === "zh" ? "zh-CN" : "en";
  return [
    "---",
    `title: ${JSON.stringify(params.title)}`,
    `description: ${JSON.stringify(params.description)}`,
    `url: ${JSON.stringify(params.url)}`,
    `lang: ${JSON.stringify(lang)}`,
    ...(params.updatedAt ? [`updatedAt: ${JSON.stringify(params.updatedAt)}`] : []),
    "agent:",
    `  instructions: ${JSON.stringify(agent.instructions)}`,
    `  endpoint: ${JSON.stringify(agent.endpoint)}`,
    `  method: ${JSON.stringify(agent.method)}`,
    `  documentation: ${JSON.stringify(agent.documentation)}`,
    "---",
    "",
  ].join("\n");
}

export function renderBenchmarkTrackMarkdown(
  snapshot: AgentSiteSnapshot,
  siteUrl: string,
  locale: Locale,
  track: ScoredTrackSlug,
): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const copy = getBenchmarksHubMessages(locale).tracks[track];
  const suiteId = BENCHMARK_TRACK_SPECS[track].suiteId;
  const rows = snapshot.benchmarks.filter((b) => b.suite.toLowerCase() === suiteId);
  const url = `${base}${prefix}/benchmarks/${track}`;
  const fm = trackFrontmatter({
    title: `${copy.title} · EvoLocal Lab`,
    description: copy.tagline,
    url,
    locale,
    siteUrl: base,
    updatedAt: snapshot.generatedAt,
  });

  const tableRows = rows.slice(0, 120).map(
    (b) =>
      `| ${b.modelTitle} | ${b.quantization || "—"} | ${b.hardwareLabel} | ${b.engine} | ${formatPercent(b.passRate)} | ${formatTps(b.speedTps)} | ${formatGiB(b.peakMemBytes)} |`,
  );

  return `${fm}# ${copy.title}

${copy.tagline}

- ${copy.predictsWorkload}
- Track code: \`${copy.code}\`
- Overview: ${base}${prefix}/benchmarks
- Hardware matrix: ${base}${prefix}/benchmarks/hardware

| Model | Quant | Hardware | Engine | Pass Rate | Speed | Peak Mem |
|---|---|---|---|---|---|---|
${tableRows.length > 0 ? tableRows.join("\n") : "| — | — | — | — | — | — | — |"}
`;
}

export function renderHardwareMatrixMarkdown(
  snapshot: AgentSiteSnapshot,
  siteUrl: string,
  locale: Locale,
): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const copy = getBenchmarksHubMessages(locale).hardwarePage;
  const url = `${base}${prefix}/benchmarks/hardware`;
  const counts = new Map<string, number>();
  for (const row of snapshot.benchmarks) {
    counts.set(row.hardwareLabel, (counts.get(row.hardwareLabel) ?? 0) + 1);
  }
  const list = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([hw, count]) => `- ${hw} (${count})`);

  const fm = trackFrontmatter({
    title: `${copy.heading} · EvoLocal Lab`,
    description: copy.metaDescription,
    url,
    locale,
    siteUrl: base,
    updatedAt: snapshot.generatedAt,
  });

  return `${fm}# ${copy.heading}

${copy.subtitle}

${list.join("\n")}
`;
}

export function renderBenchmarksSubmissionsMarkdown(
  snapshot: AgentSiteSnapshot,
  siteUrl: string,
  locale: Locale,
): string {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = locale === "zh" ? "/zh" : "";
  const copy = getBenchmarksHubMessages(locale).submissionsPage;
  const url = `${base}${prefix}/benchmarks/submissions`;
  const fm = trackFrontmatter({
    title: `${copy.heading} · EvoLocal Lab`,
    description: copy.metaDescription,
    url,
    locale,
    siteUrl: base,
    updatedAt: snapshot.generatedAt,
  });

  return `${fm}# ${copy.heading}

${copy.subtitle}

- Overview: ${base}${prefix}/benchmarks
- Hardware matrix: ${base}${prefix}/benchmarks/hardware
- Official snapshot JSON: ${base}/data/benchmarks.json
`;
}

export function renderTrackMirrorFiles(
  snapshot: AgentSiteSnapshot,
  siteUrl: string,
  locale: Locale,
): Array<{ relativePath: string; content: string }> {
  const prefix = locale === "zh" ? "md/zh" : "md";
  return [
    ...SCORED_TRACK_SLUGS.map((track) => ({
      relativePath: `${prefix}/benchmarks/${track}.md`,
      content: renderBenchmarkTrackMarkdown(snapshot, siteUrl, locale, track),
    })),
    {
      relativePath: `${prefix}/benchmarks/hardware.md`,
      content: renderHardwareMatrixMarkdown(snapshot, siteUrl, locale),
    },
    {
      relativePath: `${prefix}/benchmarks/submissions.md`,
      content: renderBenchmarksSubmissionsMarkdown(snapshot, siteUrl, locale),
    },
  ];
}
