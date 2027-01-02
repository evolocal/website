import { artworkKey } from "@/components/site/pelican-gallery-card";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";

export interface ParsedArtworkId {
  submissionId: number;
  caseId: string;
}

const ARTWORK_URL_ID_RE = /^([1-9]\d{0,14})[-:]([a-zA-Z0-9._-]+)$/;

export function parseArtworkUrlId(raw: string | null): ParsedArtworkId | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = ARTWORK_URL_ID_RE.exec(trimmed);
  if (!match) return null;
  const submissionId = Number(match[1]);
  const caseId = match[2];
  if (!Number.isSafeInteger(submissionId) || submissionId <= 0 || !caseId) return null;
  return { submissionId, caseId };
}

export function filterPelicanArtworks(
  rows: readonly PublicBenchmarkSvg[],
  rawQuery: string,
  metaOf: (row: PublicBenchmarkSvg) => CatalogArtifactMeta | undefined,
): PublicBenchmarkSvg[] {
  const terms = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return [...rows];

  return rows.filter((row) => {
    const meta = metaOf(row);
    const haystack = [
      meta?.title,
      meta?.quantization,
      meta?.model_publisher,
      meta?.artifact_publisher,
      meta?.base_model,
      row.model_title,
      row.model_quantization,
      row.model_publisher,
      row.artifact_id,
      row.hardware_label,
      row.hardware_class,
      row.engine,
      row.backend,
      row.submitter_login,
    ]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join(" ")
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function resolveLightboxRows(
  rows: readonly PublicBenchmarkSvg[],
  deepLinkedRow: PublicBenchmarkSvg | null,
): PublicBenchmarkSvg[] {
  if (!deepLinkedRow) return [...rows];
  const targetKey = artworkKey(deepLinkedRow);
  if (rows.some((row) => artworkKey(row) === targetKey)) return [...rows];
  return [deepLinkedRow, ...rows];
}
