CREATE OR REPLACE FUNCTION "public"."refresh_community_aggregate_bucket"(
  p_artifact_id text,
  p_hardware_class text,
  p_engine text,
  p_backend text,
  p_suite text,
  p_bundle_version text,
  p_scorer_version text,
  p_reasoning_mode text,
  p_speed_metric text,
  p_agent_id text DEFAULT '',
  p_context_tier integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF p_artifact_id IS NULL
    OR p_hardware_class IS NULL
    OR p_engine IS NULL
    OR p_backend IS NULL
    OR p_suite IS NULL
    OR p_bundle_version IS NULL
    OR p_scorer_version IS NULL
    OR p_reasoning_mode IS NULL
    OR p_speed_metric IS NULL
    OR p_agent_id IS NULL
    OR p_context_tier IS NULL
  THEN
    RETURN;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    731257742,
    "public"."community_aggregate_bucket_lock_key"(
      p_artifact_id,
      p_hardware_class,
      p_engine,
      p_backend,
      p_suite,
      p_bundle_version,
      p_scorer_version,
      p_reasoning_mode,
      p_speed_metric,
      p_agent_id,
      p_context_tier
    )
  );

  WITH eligible AS (
    SELECT s.*
    FROM "public"."benchmark_submissions" s
    JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
    WHERE s."status" = 'approved'
      AND s."binding_confidence" = 'catalog_matched'
      AND p."trust_level" <> 'blocked'
      AND s."speed_tps" IS NOT NULL
      AND lower(btrim(s."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
      AND lower(btrim(s."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
      AND s."artifact_id" = p_artifact_id
      AND s."hardware_class" = p_hardware_class
      AND s."engine" = p_engine
      AND s."backend" = p_backend
      AND s."suite" = p_suite
      AND s."bundle_version" = p_bundle_version
      AND s."scorer_version" = p_scorer_version
      AND s."reasoning_mode" = p_reasoning_mode
      AND s."speed_metric" = p_speed_metric
      AND ((p_agent_id = '' AND s."agent_id" IS NULL) OR s."agent_id" = p_agent_id)
      AND (
        (p_suite <> 'agent-interaction' AND p_context_tier = 0)
        OR (
          p_suite = 'agent-interaction'
          AND "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size") = p_context_tier
        )
      )
  ),
  rep_launch AS (
    SELECT e."launch_config"
    FROM eligible e
    WHERE e."launch_config" IS NOT NULL
    ORDER BY
      e."pass_rate" DESC NULLS LAST,
      e."speed_tps" DESC NULLS LAST,
      COALESCE(e."reviewed_at", e."created_at") DESC,
      e."id" DESC
    LIMIT 1
  ),
  rep_agent AS (
    SELECT e."agent_metrics"
    FROM eligible e
    WHERE e."agent_metrics" IS NOT NULL
    ORDER BY
      e."pass_rate" DESC NULLS LAST,
      e."speed_tps" DESC NULLS LAST,
      COALESCE(e."reviewed_at", e."created_at") DESC,
      e."id" DESC
    LIMIT 1
  ),
  curve_agg AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'bucket', c.bucket,
          'min_tokens', c.min_tokens,
          'max_tokens', c.max_tokens,
          'turns', c.turns,
          'decode_tps_median', c.decode_tps_median,
          'warm_ttft_median_ms', c.warm_ttft_median_ms
        )
        ORDER BY c.min_tokens ASC, c.max_tokens ASC, c.bucket ASC
      ),
      '[]'::jsonb
    ) AS curve
    FROM (
      SELECT
        pt->>'bucket' AS bucket,
        min((pt->>'min_tokens')::int) AS min_tokens,
        max((pt->>'max_tokens')::int) AS max_tokens,
        GREATEST(1, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY (pt->>'turns')::double precision))::int) AS turns,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (pt->>'decode_tps_median')::double precision)
          FILTER (WHERE jsonb_typeof(pt->'decode_tps_median') = 'number') AS decode_tps_median,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (pt->>'warm_ttft_median_ms')::double precision)
          FILTER (WHERE jsonb_typeof(pt->'warm_ttft_median_ms') = 'number') AS warm_ttft_median_ms
      FROM eligible e
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(e."agent_metrics"->'decode_curve') = 'array'
          THEN e."agent_metrics"->'decode_curve'
          ELSE '[]'::jsonb
        END
      ) AS pt
      WHERE e."agent_metrics" IS NOT NULL
        AND jsonb_typeof(pt) = 'object'
        AND NULLIF(btrim(pt->>'bucket'), '') IS NOT NULL
      GROUP BY pt->>'bucket'
      ORDER BY
        count(*) DESC,
        min((pt->>'min_tokens')::int) ASC,
        max((pt->>'max_tokens')::int) ASC,
        pt->>'bucket' ASC
      LIMIT 12
    ) c
  ),
  agent_agg AS (
    SELECT
      CASE WHEN count(*) FILTER (WHERE e."agent_metrics" IS NOT NULL) = 0 THEN NULL
      ELSE (
        SELECT jsonb_build_object(
          'agent_id', ra."agent_metrics"->>'agent_id',
          'agent_version', ra."agent_metrics"->>'agent_version',
          'protocol_mode', ra."agent_metrics"->>'protocol_mode',
          'scenario_id', ra."agent_metrics"->>'scenario_id',
          'context_tier', COALESCE(
            NULLIF(p_context_tier, 0),
            CASE
              WHEN jsonb_typeof(ra."agent_metrics"->'context_tier') = 'number'
                AND (ra."agent_metrics"->>'context_tier') ~ '^[0-9]+$'
              THEN (ra."agent_metrics"->>'context_tier')::int
              ELSE NULL
            END
          ),
          'actual_context_min_tokens', agg.ctx_min,
          'actual_context_median_tokens', CASE
            WHEN agg.ctx_med IS NULL THEN NULL
            WHEN agg.ctx_min IS NOT NULL AND agg.ctx_max IS NOT NULL THEN LEAST(GREATEST(agg.ctx_med, agg.ctx_min), GREATEST(agg.ctx_max, agg.ctx_min))
            WHEN agg.ctx_min IS NOT NULL THEN GREATEST(agg.ctx_med, agg.ctx_min)
            WHEN agg.ctx_max IS NOT NULL THEN LEAST(agg.ctx_med, agg.ctx_max)
            ELSE agg.ctx_med
          END,
          'actual_context_max_tokens', CASE
            WHEN agg.ctx_min IS NOT NULL AND agg.ctx_max IS NOT NULL THEN GREATEST(agg.ctx_max, agg.ctx_min)
            ELSE agg.ctx_max
          END,
          'sweet_spot_reached', agg.sweet_spot_reached,
          'cold_prefill_tps', agg.cold_prefill_tps,
          'cold_ttft_s', agg.cold_ttft_s,
          'prefill_source', CASE
            WHEN jsonb_typeof(ra."agent_metrics"->'prefill_source') = 'string'
            THEN ra."agent_metrics"->>'prefill_source'
            ELSE NULL
          END,
          'warm_ttft_p50_ms', agg.warm_ttft_p50_ms,
          'warm_ttft_p95_ms', CASE
            WHEN agg.warm_ttft_p50_ms IS NOT NULL AND agg.warm_ttft_p95_ms IS NOT NULL
            THEN GREATEST(agg.warm_ttft_p95_ms, agg.warm_ttft_p50_ms)
            ELSE agg.warm_ttft_p95_ms
          END,
          'incremental_prefill_tps', agg.incremental_prefill_tps,
          'cache_hit_rate', agg.cache_hit_rate,
          'agent_prefix_stability', agg.agent_prefix_stability,
          'decode_tps_median', agg.decode_tps_median,
          'decode_curve', (SELECT curve FROM curve_agg),
          'primary_turns', COALESCE(agg.primary_turns, (ra."agent_metrics"->>'primary_turns')::int, 0),
          'total_tool_calls', COALESCE(agg.total_tool_calls, (ra."agent_metrics"->>'total_tool_calls')::int, 0),
          'valid_tool_call_rate', CASE
            WHEN COALESCE(agg.total_tool_calls, (ra."agent_metrics"->>'total_tool_calls')::int, 0) = 0 THEN NULL
            ELSE agg.valid_tool_call_rate
          END,
          'protocol_errors', COALESCE(agg.protocol_errors, (ra."agent_metrics"->>'protocol_errors')::int, 0),
          'compaction_count', COALESCE(agg.compaction_count, (ra."agent_metrics"->>'compaction_count')::int, 0),
          'completion_status', ra."agent_metrics"->>'completion_status',
          'wall_time_s', CASE
            WHEN agg.wall_time_s IS NOT NULL AND agg.model_time_s IS NOT NULL
            THEN GREATEST(agg.wall_time_s, agg.model_time_s)
            ELSE agg.wall_time_s
          END,
          'model_time_s', agg.model_time_s,
          'agent_overhead_s', agg.agent_overhead_s
        )
        FROM rep_agent ra
        CROSS JOIN (
          SELECT
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'actual_context_min_tokens'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'actual_context_min_tokens') = 'number'))::int AS ctx_min,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'actual_context_median_tokens'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'actual_context_median_tokens') = 'number'))::int AS ctx_med,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'actual_context_max_tokens'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'actual_context_max_tokens') = 'number'))::int AS ctx_max,
            (count(*) FILTER (WHERE (e2."agent_metrics"->>'sweet_spot_reached')::boolean) * 2
              >= count(*) FILTER (WHERE e2."agent_metrics" IS NOT NULL)) AS sweet_spot_reached,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'cold_prefill_tps'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'cold_prefill_tps') = 'number') AS cold_prefill_tps,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'cold_ttft_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'cold_ttft_s') = 'number') AS cold_ttft_s,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'warm_ttft_p50_ms'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'warm_ttft_p50_ms') = 'number') AS warm_ttft_p50_ms,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'warm_ttft_p95_ms'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'warm_ttft_p95_ms') = 'number') AS warm_ttft_p95_ms,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'incremental_prefill_tps'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'incremental_prefill_tps') = 'number') AS incremental_prefill_tps,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'cache_hit_rate'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'cache_hit_rate') = 'number') AS cache_hit_rate,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'agent_prefix_stability'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'agent_prefix_stability') = 'number') AS agent_prefix_stability,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'decode_tps_median'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'decode_tps_median') = 'number') AS decode_tps_median,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'primary_turns'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'primary_turns') = 'number'))::int AS primary_turns,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'total_tool_calls'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'total_tool_calls') = 'number'))::int AS total_tool_calls,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'valid_tool_call_rate'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'valid_tool_call_rate') = 'number') AS valid_tool_call_rate,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'protocol_errors'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'protocol_errors') = 'number'))::int AS protocol_errors,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'compaction_count'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'compaction_count') = 'number'))::int AS compaction_count,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'wall_time_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'wall_time_s') = 'number') AS wall_time_s,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'model_time_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'model_time_s') = 'number') AS model_time_s,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'agent_overhead_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'agent_overhead_s') = 'number') AS agent_overhead_s
          FROM eligible e2
          WHERE e2."agent_metrics" IS NOT NULL
        ) agg
      )
      END AS metrics
    FROM eligible e
  )
  INSERT INTO "public"."community_aggregates_cache" (
    "artifact_id",
    "hardware_class",
    "engine",
    "backend",
    "suite",
    "bundle_version",
    "scorer_version",
    "reasoning_mode",
    "speed_metric",
    "agent_id",
    "context_tier",
    "median_tps",
    "p25_tps",
    "p75_tps",
    "median_pass_rate",
    "sample_count",
    "contributor_count",
    "updated_at",
    "median_peak_mem_bytes",
    "median_peak_gpu_mem_bytes",
    "median_latency_p50_ms",
    "median_category_pass_rates",
    "recommended_launch_config",
    "median_agent_metrics"
  )
  SELECT
    s."artifact_id",
    s."hardware_class",
    s."engine",
    s."backend",
    s."suite",
    s."bundle_version",
    s."scorer_version",
    s."reasoning_mode",
    s."speed_metric",
    COALESCE(s."agent_id", '') AS "agent_id",
    "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size") AS "context_tier",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."speed_tps") AS "median_tps",
    percentile_cont(0.25) WITHIN GROUP (ORDER BY s."speed_tps") AS "p25_tps",
    percentile_cont(0.75) WITHIN GROUP (ORDER BY s."speed_tps") AS "p75_tps",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."pass_rate") FILTER (WHERE s."pass_rate" IS NOT NULL) AS "median_pass_rate",
    count(*)::int AS "sample_count",
    count(DISTINCT s."user_id")::int AS "contributor_count",
    max(COALESCE(s."reviewed_at", s."created_at")) AS "updated_at",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."peak_mem_bytes") FILTER (WHERE s."peak_mem_bytes" IS NOT NULL) AS "median_peak_mem_bytes",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."peak_gpu_mem_bytes") FILTER (WHERE s."peak_gpu_mem_bytes" IS NOT NULL) AS "median_peak_gpu_mem_bytes",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."latency_p50_ms") FILTER (WHERE s."latency_p50_ms" IS NOT NULL) AS "median_latency_p50_ms",
    NULLIF(
      jsonb_strip_nulls(
        jsonb_build_object(
          'os_windows',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'os_windows'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'os_windows'->'pass_rate') = 'number'),
          'os_linux',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'os_linux'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'os_linux'->'pass_rate') = 'number'),
          'os_macos',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'os_macos'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'os_macos'->'pass_rate') = 'number'),
          'instruction',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'instruction'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'instruction'->'pass_rate') = 'number'),
          'extraction',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'extraction'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'extraction'->'pass_rate') = 'number'),
          'qa',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'qa'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'qa'->'pass_rate') = 'number'),
          'math',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'math'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'math'->'pass_rate') = 'number'),
          'classification',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'classification'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'classification'->'pass_rate') = 'number'),
          'structured',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'structured'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'structured'->'pass_rate') = 'number'),
          'vision_ocr',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'vision_ocr'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'vision_ocr'->'pass_rate') = 'number'),
          'vision_chart',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'vision_chart'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'vision_chart'->'pass_rate') = 'number'),
          'vision_struct',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'vision_struct'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'vision_struct'->'pass_rate') = 'number'),
          'vision_spatial',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'vision_spatial'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'vision_spatial'->'pass_rate') = 'number'),
          'vision_dev_multi',
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_category_pass_rate"(s."category_scores", 'vision_dev_multi'))
            FILTER (WHERE jsonb_typeof(s."category_scores"->'vision_dev_multi'->'pass_rate') = 'number')
        )
      ),
      '{}'::jsonb
    ) AS "median_category_pass_rates",
    (SELECT "launch_config" FROM rep_launch) AS "recommended_launch_config",
    (SELECT "metrics" FROM agent_agg) AS "median_agent_metrics"
  FROM eligible s
  GROUP BY
    s."artifact_id",
    s."hardware_class",
    s."engine",
    s."backend",
    s."suite",
    s."bundle_version",
    s."scorer_version",
    s."reasoning_mode",
    s."speed_metric",
    COALESCE(s."agent_id", ''),
    "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size")
  ON CONFLICT (
    "artifact_id",
    "hardware_class",
    "engine",
    "backend",
    "suite",
    "bundle_version",
    "scorer_version",
    "reasoning_mode",
    "speed_metric",
    "agent_id",
    "context_tier"
  ) DO UPDATE SET
    "median_tps" = EXCLUDED."median_tps",
    "p25_tps" = EXCLUDED."p25_tps",
    "p75_tps" = EXCLUDED."p75_tps",
    "median_pass_rate" = EXCLUDED."median_pass_rate",
    "sample_count" = EXCLUDED."sample_count",
    "contributor_count" = EXCLUDED."contributor_count",
    "updated_at" = EXCLUDED."updated_at",
    "median_peak_mem_bytes" = EXCLUDED."median_peak_mem_bytes",
    "median_peak_gpu_mem_bytes" = EXCLUDED."median_peak_gpu_mem_bytes",
    "median_latency_p50_ms" = EXCLUDED."median_latency_p50_ms",
    "median_category_pass_rates" = EXCLUDED."median_category_pass_rates",
    "recommended_launch_config" = EXCLUDED."recommended_launch_config",
    "median_agent_metrics" = EXCLUDED."median_agent_metrics";

  IF NOT FOUND THEN
    DELETE FROM "public"."community_aggregates_cache"
    WHERE "artifact_id" = p_artifact_id
      AND "hardware_class" = p_hardware_class
      AND "engine" = p_engine
      AND "backend" = p_backend
      AND "suite" = p_suite
      AND "bundle_version" = p_bundle_version
      AND "scorer_version" = p_scorer_version
      AND "reasoning_mode" = p_reasoning_mode
      AND "speed_metric" = p_speed_metric
      AND "agent_id" = p_agent_id
      AND "context_tier" = p_context_tier;
  END IF;
END;
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer) FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer) FROM authenticated;
  END IF;
END $$;--> statement-breakpoint
SELECT "public"."refresh_community_aggregates"();
