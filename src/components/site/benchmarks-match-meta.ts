import type { Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { formatAgentName } from "@/modules/community/agent-interaction";
import { modelLabel, type BenchmarkRow } from "@/modules/community/benchmark-rows";
import { matchesModelHostSource } from "@/modules/community/catalog-sources";

export function buildBenchmarkMatchMeta(
  row: BenchmarkRow,
  queryLower: string,
  locale: Locale,
): { tag: string; text: string; start: number; length: number } {
  const tags =
    locale === "zh"
      ? { model: "模型", quant: "量化", author: "作者", hardware: "硬件", engine: "引擎", agent: "Agent", suite: "题集", repo: "仓库" }
      : { model: "Model", quant: "Quant", author: "Author", hardware: "Hardware", engine: "Engine", agent: "Agent", suite: "Suite", repo: "Repo" };

  const title = modelLabel(row);
  const hardwareDisplay = formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale);
  const candidates: Array<{ tag: string; text: string }> = [
    { tag: tags.model, text: `${title} · ${hardwareDisplay} · ${row.engine}/${row.backend}` },
    { tag: tags.model, text: `${row.artifactId} · ${hardwareDisplay}` },
    ...(row.meta?.quantization ? [{ tag: tags.quant, text: `${title} (${row.meta.quantization}) · ${hardwareDisplay}` }] : []),
    ...(row.meta?.model_publisher || row.meta?.artifact_publisher || row.submitter
      ? [
          {
            tag: tags.author,
            text: `${[row.meta?.model_publisher, row.meta?.artifact_publisher, row.submitter].filter(Boolean).join(" / ")} · ${title}`,
          },
        ]
      : []),
    { tag: tags.hardware, text: `${hardwareDisplay} · ${title} · ${row.engine}` },
    { tag: tags.engine, text: `${row.engine} / ${row.backend} · ${title} · ${hardwareDisplay}` },
    ...(row.agentId
      ? [{ tag: tags.agent, text: `${formatAgentName(row.agentId)} · ${title} · ${hardwareDisplay}` }]
      : []),
    { tag: tags.suite, text: `${row.suite}@${row.bundleVersion} · ${title}` },
    ...(row.meta?.sources?.map((src) => ({
      tag: tags.repo,
      text: `${src.repo} (${src.platform}) · ${title}`,
    })) ?? []),
  ];

  for (const candidate of candidates) {
    const start = candidate.text.toLowerCase().indexOf(queryLower);
    if (start >= 0) {
      return { tag: candidate.tag, text: candidate.text, start, length: queryLower.length };
    }
  }

  if (
    row.hardwareKey.toLowerCase().includes(queryLower) ||
    row.hardwareLabel.toLowerCase().includes(queryLower)
  ) {
    return { tag: tags.hardware, text: `${hardwareDisplay} · ${title}`, start: 0, length: hardwareDisplay.length };
  }
  const source =
    row.meta?.sources?.find((src) => matchesModelHostSource(queryLower, src)) ??
    row.meta?.sources?.[0];
  if (source) {
    const label = `${source.platform} · ${source.repo} · ${title}`;
    return { tag: tags.repo, text: label, start: 0, length: source.platform.length };
  }
  return { tag: tags.model, text: `${title} · ${hardwareDisplay}`, start: 0, length: title.length };
}
