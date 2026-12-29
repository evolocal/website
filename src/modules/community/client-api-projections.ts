"use client";

import { createLogger, serializeError } from "@/lib/logger";

const logger = createLogger("community:client-api");

const REPORT_METRIC_COLUMNS =
  "peak_gpu_mem_bytes, decode_tps, output_tps, latency_p50_ms, latency_p95_ms, context_size";
const LEGACY_AGGREGATE_COLUMNS =
  "artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric, median_tps, p25_tps, p75_tps, median_pass_rate, sample_count, contributor_count, updated_at";
const AGGREGATE_COLUMNS = `${LEGACY_AGGREGATE_COLUMNS}, median_peak_mem_bytes, median_peak_gpu_mem_bytes, median_latency_p50_ms`;

export const AGGREGATE_PROJECTIONS = [
  `${AGGREGATE_COLUMNS}, median_category_pass_rates, recommended_launch_config, agent_id, median_agent_metrics, context_tier`,
  `${AGGREGATE_COLUMNS}, median_category_pass_rates, recommended_launch_config, agent_id, median_agent_metrics`,
  `${AGGREGATE_COLUMNS}, median_category_pass_rates, recommended_launch_config`,
  `${AGGREGATE_COLUMNS}, median_category_pass_rates`,
  AGGREGATE_COLUMNS,
  LEGACY_AGGREGATE_COLUMNS,
] as const;

const LEGACY_SUBMISSION_COLUMNS =
  "id, artifact_id, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes, hardware_label, hardware_class, visibility, submitter_login, submitter_avatar_url, verified_at, created_at";
const SUBMISSION_COLUMNS = `${LEGACY_SUBMISSION_COLUMNS}, ${REPORT_METRIC_COLUMNS}`;

export const PUBLIC_SUBMISSION_PROJECTIONS = [
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config, agent_id, agent_metrics, hardware_spec`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config, agent_id, agent_metrics`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher`,
  SUBMISSION_COLUMNS,
  LEGACY_SUBMISSION_COLUMNS,
] as const;

const LEGACY_MY_SUBMISSION_COLUMNS =
  "id, artifact_id, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes, hardware_label, hardware_class, binding_confidence, visibility, note, note_updated_at, status, reject_reason, reviewed_at, created_at";
const MY_SUBMISSION_COLUMNS = `${LEGACY_MY_SUBMISSION_COLUMNS}, ${REPORT_METRIC_COLUMNS}`;

export const MY_SUBMISSION_PROJECTIONS = [
  `${MY_SUBMISSION_COLUMNS}, category_scores, launch_config, agent_id, agent_metrics`,
  `${MY_SUBMISSION_COLUMNS}, category_scores, launch_config`,
  `${MY_SUBMISSION_COLUMNS}, category_scores`,
  MY_SUBMISSION_COLUMNS,
  LEGACY_MY_SUBMISSION_COLUMNS,
] as const;

const LEGACY_SVG_GALLERY_COLUMNS =
  "submission_id, case_id, svg, artifact_id, engine, backend, bundle_version, reasoning_mode, speed_metric, speed_tps, hardware_label, hardware_class, submitter_login, submitter_avatar_url, verified_at";

export const SVG_GALLERY_PROJECTIONS = [
  `${LEGACY_SVG_GALLERY_COLUMNS}, model_title, model_quantization, model_publisher`,
  LEGACY_SVG_GALLERY_COLUMNS,
] as const;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isRowArray<T>(value: unknown): value is T[] {
  return Array.isArray(value) && value.every(isPlainObject);
}

export function isMissingColumnError(err: unknown): boolean {
  return err instanceof Error && /column .* does not exist|42703/i.test(err.message);
}

export function isRangeOutOfBoundsError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String(err.code ?? "") : "";
  const message = "message" in err ? String(err.message ?? "") : "";
  return code === "PGRST103" || /range not satisfiable/i.test(message);
}

export async function withColumnFallbacks<T>(
  source: string,
  projections: readonly string[],
  run: (columns: string) => Promise<T>,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run(projections[i]);
    } catch (err) {
      if (i >= projections.length - 1 || !isMissingColumnError(err)) throw err;
      logger.warn("community_column_fallback", {
        source,
        from_index: i,
        to_index: i + 1,
        error: serializeError(err),
      });
    }
  }
}
