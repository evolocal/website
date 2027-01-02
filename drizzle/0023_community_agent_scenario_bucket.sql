DELETE FROM "public"."benchmark_submissions"
WHERE "suite" = 'agent-interaction'
  AND (
    split_part(btrim("bundle_version"), '.', 1) <> '2'
    OR lower(btrim(COALESCE("agent_metrics"->>'scenario_id', ''))) = 'agent-repo-debug-v1'
    OR COALESCE("agent_metrics"->>'completion_status', '') NOT IN ('completed', 'task_failed')
    OR COALESCE("pass_rate", 0) <= 0
    OR COALESCE("passed", 0) <= 0
    OR COALESCE("total", 0) <= 0
  );--> statement-breakpoint
DROP INDEX IF EXISTS "community_aggregates_cache_order_idx";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."community_aggregate_scenario_id"(
  p_suite text,
  p_agent_metrics jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE
    WHEN p_suite IS DISTINCT FROM 'agent-interaction' THEN ''
    WHEN pg_catalog.jsonb_typeof(p_agent_metrics->'scenario_id') = 'string'
    THEN COALESCE(
      NULLIF(pg_catalog.btrim(pg_catalog.left(pg_catalog.btrim(p_agent_metrics->>'scenario_id'), 128)), ''),
      ''
    )
    ELSE ''
  END;
$$;--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ADD COLUMN "scenario_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "public"."community_aggregates_cache"
SET "scenario_id" = "public"."community_aggregate_scenario_id"("suite", "median_agent_metrics");--> statement-breakpoint
DELETE FROM "public"."community_aggregates_cache"
WHERE "suite" = 'agent-interaction'
  AND (
    split_part(btrim("bundle_version"), '.', 1) <> '2'
    OR lower(btrim("scenario_id")) = 'agent-repo-debug-v1'
    OR lower(btrim(COALESCE("median_agent_metrics"->>'scenario_id', ''))) = 'agent-repo-debug-v1'
    OR COALESCE("median_agent_metrics"->>'completion_status', '') NOT IN ('completed', 'task_failed')
    OR COALESCE("median_pass_rate", 0) <= 0
  );--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" DROP CONSTRAINT "community_aggregates_cache_pkey";--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ADD CONSTRAINT "community_aggregates_cache_pkey" PRIMARY KEY("artifact_id","hardware_class","engine","backend","suite","bundle_version","scorer_version","reasoning_mode","speed_metric","agent_id","context_tier","scenario_id");--> statement-breakpoint
CREATE INDEX "community_aggregates_cache_order_idx" ON "public"."community_aggregates_cache" USING btree ("sample_count" DESC NULLS FIRST,"artifact_id","hardware_class","engine","backend","suite","bundle_version","reasoning_mode","speed_metric","agent_id","context_tier","scenario_id","scorer_version");--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ADD CONSTRAINT "community_aggregates_cache_scenario_id_check" CHECK (char_length("community_aggregates_cache"."scenario_id") <= 128 and btrim("community_aggregates_cache"."scenario_id") = "community_aggregates_cache"."scenario_id" and ("community_aggregates_cache"."suite" = 'agent-interaction' or "community_aggregates_cache"."scenario_id" = ''));--> statement-breakpoint
ALTER TABLE "benchmark_submissions" ADD CONSTRAINT "benchmark_submissions_agent_v2_only_check" CHECK ("benchmark_submissions"."suite" <> 'agent-interaction' or (split_part(btrim("benchmark_submissions"."bundle_version"), '.', 1) = '2' and lower(btrim(coalesce("benchmark_submissions"."agent_metrics"->>'scenario_id', ''))) <> 'agent-repo-debug-v1' and coalesce("benchmark_submissions"."agent_metrics"->>'completion_status', '') in ('completed', 'task_failed') and "benchmark_submissions"."pass_rate" is not null and "benchmark_submissions"."pass_rate" > 0 and "benchmark_submissions"."passed" is not null and "benchmark_submissions"."passed" > 0 and "benchmark_submissions"."total" is not null and "benchmark_submissions"."total" > 0));--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ADD CONSTRAINT "community_aggregates_cache_agent_v2_only_check" CHECK ("community_aggregates_cache"."suite" <> 'agent-interaction' or (split_part(btrim("community_aggregates_cache"."bundle_version"), '.', 1) = '2' and lower(btrim("community_aggregates_cache"."scenario_id")) <> 'agent-repo-debug-v1' and coalesce("community_aggregates_cache"."median_agent_metrics"->>'completion_status', '') in ('completed', 'task_failed') and "community_aggregates_cache"."median_pass_rate" is not null and "community_aggregates_cache"."median_pass_rate" > 0));--> statement-breakpoint
DROP FUNCTION IF EXISTS "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text, text, integer);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."community_aggregate_bucket_lock_key"(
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
  p_context_tier integer DEFAULT 0,
  p_scenario_id text DEFAULT ''
)
RETURNS integer
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
  SELECT pg_catalog.hashtext(
    pg_catalog.concat_ws(
      pg_catalog.chr(31),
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
      p_context_tier::text,
      p_scenario_id
    )
  );
$$;--> statement-breakpoint
DROP FUNCTION IF EXISTS "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer);--> statement-breakpoint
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
  p_context_tier integer DEFAULT 0,
  p_scenario_id text DEFAULT ''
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
    OR p_scenario_id IS NULL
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
      p_context_tier,
      p_scenario_id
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
        (p_suite <> 'agent-interaction' AND p_context_tier = 0 AND p_scenario_id = '')
        OR (
          p_suite = 'agent-interaction'
          AND "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size") = p_context_tier
          AND "public"."community_aggregate_scenario_id"(s."suite", s."agent_metrics") = p_scenario_id
        )
      )
  ),
  cat_agg AS (
    SELECT NULLIF(jsonb_object_agg(c.cat_key, to_jsonb(c.median_pass_rate)), '{}'::jsonb) AS rates
    FROM (
      SELECT
        kv.key AS cat_key,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (kv.value->>'pass_rate')::double precision) AS median_pass_rate
      FROM eligible e
      CROSS JOIN LATERAL jsonb_each(
        CASE WHEN jsonb_typeof(e."category_scores") = 'object'
          THEN e."category_scores"
          ELSE '{}'::jsonb
        END
      ) AS kv(key, value)
      WHERE jsonb_typeof(kv.value) = 'object'
        AND jsonb_typeof(kv.value->'pass_rate') = 'number'
      GROUP BY kv.key
    ) c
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
          'scenario_id', COALESCE(NULLIF(p_scenario_id, ''), ra."agent_metrics"->>'scenario_id'),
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
    "scenario_id",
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
    "public"."community_aggregate_scenario_id"(s."suite", s."agent_metrics") AS "scenario_id",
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
    (SELECT rates FROM cat_agg) AS "median_category_pass_rates",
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
    "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size"),
    "public"."community_aggregate_scenario_id"(s."suite", s."agent_metrics")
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
    "context_tier",
    "scenario_id"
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
      AND "context_tier" = p_context_tier
      AND "scenario_id" = p_scenario_id;
  END IF;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."refresh_community_aggregates"()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_bucket record;
BEGIN
  FOR v_bucket IN
    SELECT DISTINCT
      b."artifact_id",
      b."hardware_class",
      b."engine",
      b."backend",
      b."suite",
      b."bundle_version",
      b."scorer_version",
      b."reasoning_mode",
      b."speed_metric",
      b."agent_id",
      b."context_tier",
      b."scenario_id"
    FROM (
      SELECT
        s."artifact_id", s."hardware_class", s."engine", s."backend",
        s."suite", s."bundle_version", s."scorer_version", s."reasoning_mode", s."speed_metric",
        COALESCE(s."agent_id", '') AS "agent_id",
        "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size") AS "context_tier",
        "public"."community_aggregate_scenario_id"(s."suite", s."agent_metrics") AS "scenario_id"
      FROM "public"."benchmark_submissions" s
      JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
      WHERE s."status" = 'approved'
        AND s."binding_confidence" = 'catalog_matched'
        AND p."trust_level" <> 'blocked'
        AND s."speed_tps" IS NOT NULL
        AND lower(btrim(s."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        AND lower(btrim(s."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
      UNION
      SELECT
        c."artifact_id", c."hardware_class", c."engine", c."backend",
        c."suite", c."bundle_version", c."scorer_version", c."reasoning_mode", c."speed_metric",
        c."agent_id",
        c."context_tier",
        c."scenario_id"
      FROM "public"."community_aggregates_cache" c
    ) b
    ORDER BY
      b."artifact_id", b."hardware_class", b."engine", b."backend",
      b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
  LOOP
    PERFORM "public"."refresh_community_aggregate_bucket"(
      v_bucket."artifact_id",
      v_bucket."hardware_class",
      v_bucket."engine",
      v_bucket."backend",
      v_bucket."suite",
      v_bucket."bundle_version",
      v_bucket."scorer_version",
      v_bucket."reasoning_mode",
      v_bucket."speed_metric",
      v_bucket."agent_id",
      v_bucket."context_tier",
      v_bucket."scenario_id"
    );
  END LOOP;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_community_aggregates_on_submission_insert"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_bucket record;
BEGIN
  PERFORM 1
  FROM "public"."user_profiles" p
  WHERE p."user_id" IN (
    SELECT DISTINCT n."user_id"
    FROM new_rows n
    WHERE n."status" = 'approved'
      AND n."binding_confidence" = 'catalog_matched'
      AND n."speed_tps" IS NOT NULL
      AND lower(btrim(n."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
      AND lower(btrim(n."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
  )
  ORDER BY p."user_id"
  FOR SHARE;

  FOR v_bucket IN
    SELECT
      b."artifact_id",
      b."hardware_class",
      b."engine",
      b."backend",
      b."suite",
      b."bundle_version",
      b."scorer_version",
      b."reasoning_mode",
      b."speed_metric",
      b."agent_id",
      b."context_tier",
      b."scenario_id"
    FROM (
      SELECT DISTINCT
        n."artifact_id",
        n."hardware_class",
        n."engine",
        n."backend",
        n."suite",
        n."bundle_version",
        n."scorer_version",
        n."reasoning_mode",
        n."speed_metric",
        COALESCE(n."agent_id", '') AS "agent_id",
        "public"."community_aggregate_context_tier"(n."suite", n."agent_metrics", n."context_size") AS "context_tier",
        "public"."community_aggregate_scenario_id"(n."suite", n."agent_metrics") AS "scenario_id"
      FROM new_rows n
      WHERE n."status" = 'approved'
        AND n."binding_confidence" = 'catalog_matched'
        AND n."speed_tps" IS NOT NULL
        AND lower(btrim(n."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        AND lower(btrim(n."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
    ) b
    ORDER BY
      "public"."community_aggregate_bucket_lock_key"(
        b."artifact_id", b."hardware_class", b."engine", b."backend",
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
      ),
      b."artifact_id", b."hardware_class", b."engine", b."backend",
      b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
  LOOP
    PERFORM "public"."refresh_community_aggregate_bucket"(
      v_bucket."artifact_id",
      v_bucket."hardware_class",
      v_bucket."engine",
      v_bucket."backend",
      v_bucket."suite",
      v_bucket."bundle_version",
      v_bucket."scorer_version",
      v_bucket."reasoning_mode",
      v_bucket."speed_metric",
      v_bucket."agent_id",
      v_bucket."context_tier",
      v_bucket."scenario_id"
    );
  END LOOP;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_community_aggregates_on_submission_update"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_bucket record;
BEGIN
  PERFORM 1
  FROM "public"."user_profiles" p
  WHERE p."user_id" IN (
    SELECT DISTINCT n."user_id"
    FROM old_rows o
    JOIN new_rows n ON n."id" = o."id"
    WHERE n."status" = 'approved'
      AND n."binding_confidence" = 'catalog_matched'
      AND n."speed_tps" IS NOT NULL
      AND lower(btrim(n."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
      AND lower(btrim(n."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
      AND (
        o."artifact_id" IS DISTINCT FROM n."artifact_id"
        OR o."hardware_class" IS DISTINCT FROM n."hardware_class"
        OR o."hardware_label" IS DISTINCT FROM n."hardware_label"
        OR o."engine" IS DISTINCT FROM n."engine"
        OR o."backend" IS DISTINCT FROM n."backend"
        OR o."suite" IS DISTINCT FROM n."suite"
        OR o."bundle_version" IS DISTINCT FROM n."bundle_version"
        OR o."scorer_version" IS DISTINCT FROM n."scorer_version"
        OR o."reasoning_mode" IS DISTINCT FROM n."reasoning_mode"
        OR o."speed_metric" IS DISTINCT FROM n."speed_metric"
        OR o."agent_id" IS DISTINCT FROM n."agent_id"
        OR o."context_size" IS DISTINCT FROM n."context_size"
        OR o."status" IS DISTINCT FROM n."status"
        OR o."binding_confidence" IS DISTINCT FROM n."binding_confidence"
        OR o."user_id" IS DISTINCT FROM n."user_id"
        OR o."speed_tps" IS DISTINCT FROM n."speed_tps"
        OR o."pass_rate" IS DISTINCT FROM n."pass_rate"
        OR o."reviewed_at" IS DISTINCT FROM n."reviewed_at"
        OR o."created_at" IS DISTINCT FROM n."created_at"
        OR o."peak_mem_bytes" IS DISTINCT FROM n."peak_mem_bytes"
        OR o."peak_gpu_mem_bytes" IS DISTINCT FROM n."peak_gpu_mem_bytes"
        OR o."latency_p50_ms" IS DISTINCT FROM n."latency_p50_ms"
        OR o."category_scores" IS DISTINCT FROM n."category_scores"
        OR o."launch_config" IS DISTINCT FROM n."launch_config"
        OR o."agent_metrics" IS DISTINCT FROM n."agent_metrics"
      )
  )
  ORDER BY p."user_id"
  FOR SHARE;

  FOR v_bucket IN
    WITH changed AS (
      SELECT
        o."artifact_id" AS old_artifact_id,
        o."hardware_class" AS old_hardware_class,
        o."engine" AS old_engine,
        o."backend" AS old_backend,
        o."suite" AS old_suite,
        o."bundle_version" AS old_bundle_version,
        o."scorer_version" AS old_scorer_version,
        o."reasoning_mode" AS old_reasoning_mode,
        o."speed_metric" AS old_speed_metric,
        COALESCE(o."agent_id", '') AS old_agent_id,
        "public"."community_aggregate_context_tier"(o."suite", o."agent_metrics", o."context_size") AS old_context_tier,
        "public"."community_aggregate_scenario_id"(o."suite", o."agent_metrics") AS old_scenario_id,
        n."artifact_id" AS new_artifact_id,
        n."hardware_class" AS new_hardware_class,
        n."engine" AS new_engine,
        n."backend" AS new_backend,
        n."suite" AS new_suite,
        n."bundle_version" AS new_bundle_version,
        n."scorer_version" AS new_scorer_version,
        n."reasoning_mode" AS new_reasoning_mode,
        n."speed_metric" AS new_speed_metric,
        COALESCE(n."agent_id", '') AS new_agent_id,
        "public"."community_aggregate_context_tier"(n."suite", n."agent_metrics", n."context_size") AS new_context_tier,
        "public"."community_aggregate_scenario_id"(n."suite", n."agent_metrics") AS new_scenario_id,
        (
          o."status" = 'approved'
          AND o."binding_confidence" = 'catalog_matched'
          AND o."speed_tps" IS NOT NULL
          AND lower(btrim(o."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND lower(btrim(o."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        ) AS old_eligible,
        (
          n."status" = 'approved'
          AND n."binding_confidence" = 'catalog_matched'
          AND n."speed_tps" IS NOT NULL
          AND lower(btrim(n."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND lower(btrim(n."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        ) AS new_eligible,
        (
          o."artifact_id" IS DISTINCT FROM n."artifact_id"
          OR o."hardware_class" IS DISTINCT FROM n."hardware_class"
          OR o."hardware_label" IS DISTINCT FROM n."hardware_label"
          OR o."engine" IS DISTINCT FROM n."engine"
          OR o."backend" IS DISTINCT FROM n."backend"
          OR o."suite" IS DISTINCT FROM n."suite"
          OR o."bundle_version" IS DISTINCT FROM n."bundle_version"
          OR o."scorer_version" IS DISTINCT FROM n."scorer_version"
          OR o."reasoning_mode" IS DISTINCT FROM n."reasoning_mode"
          OR o."speed_metric" IS DISTINCT FROM n."speed_metric"
          OR o."agent_id" IS DISTINCT FROM n."agent_id"
          OR o."context_size" IS DISTINCT FROM n."context_size"
          OR o."status" IS DISTINCT FROM n."status"
          OR o."binding_confidence" IS DISTINCT FROM n."binding_confidence"
          OR o."user_id" IS DISTINCT FROM n."user_id"
          OR o."speed_tps" IS DISTINCT FROM n."speed_tps"
          OR o."pass_rate" IS DISTINCT FROM n."pass_rate"
          OR o."reviewed_at" IS DISTINCT FROM n."reviewed_at"
          OR o."created_at" IS DISTINCT FROM n."created_at"
          OR o."peak_mem_bytes" IS DISTINCT FROM n."peak_mem_bytes"
          OR o."peak_gpu_mem_bytes" IS DISTINCT FROM n."peak_gpu_mem_bytes"
          OR o."latency_p50_ms" IS DISTINCT FROM n."latency_p50_ms"
          OR o."category_scores" IS DISTINCT FROM n."category_scores"
          OR o."launch_config" IS DISTINCT FROM n."launch_config"
          OR o."agent_metrics" IS DISTINCT FROM n."agent_metrics"
        ) AS affects_agg
      FROM old_rows o
      JOIN new_rows n ON n."id" = o."id"
    ),
    affected_buckets AS (
      SELECT
        old_artifact_id AS "artifact_id",
        old_hardware_class AS "hardware_class",
        old_engine AS "engine",
        old_backend AS "backend",
        old_suite AS "suite",
        old_bundle_version AS "bundle_version",
        old_scorer_version AS "scorer_version",
        old_reasoning_mode AS "reasoning_mode",
        old_speed_metric AS "speed_metric",
        old_agent_id AS "agent_id",
        old_context_tier AS "context_tier",
        old_scenario_id AS "scenario_id"
      FROM changed
      WHERE affects_agg AND old_eligible
      UNION
      SELECT
        new_artifact_id,
        new_hardware_class,
        new_engine,
        new_backend,
        new_suite,
        new_bundle_version,
        new_scorer_version,
        new_reasoning_mode,
        new_speed_metric,
        new_agent_id,
        new_context_tier,
        new_scenario_id
      FROM changed
      WHERE affects_agg AND new_eligible
    )
    SELECT
      b."artifact_id",
      b."hardware_class",
      b."engine",
      b."backend",
      b."suite",
      b."bundle_version",
      b."scorer_version",
      b."reasoning_mode",
      b."speed_metric",
      b."agent_id",
      b."context_tier",
      b."scenario_id"
    FROM affected_buckets b
    ORDER BY
      "public"."community_aggregate_bucket_lock_key"(
        b."artifact_id", b."hardware_class", b."engine", b."backend",
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
      ),
      b."artifact_id", b."hardware_class", b."engine", b."backend",
      b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
  LOOP
    PERFORM "public"."refresh_community_aggregate_bucket"(
      v_bucket."artifact_id",
      v_bucket."hardware_class",
      v_bucket."engine",
      v_bucket."backend",
      v_bucket."suite",
      v_bucket."bundle_version",
      v_bucket."scorer_version",
      v_bucket."reasoning_mode",
      v_bucket."speed_metric",
      v_bucket."agent_id",
      v_bucket."context_tier",
      v_bucket."scenario_id"
    );
  END LOOP;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_community_aggregates_on_submission_delete"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_bucket record;
BEGIN
  FOR v_bucket IN
    SELECT
      b."artifact_id",
      b."hardware_class",
      b."engine",
      b."backend",
      b."suite",
      b."bundle_version",
      b."scorer_version",
      b."reasoning_mode",
      b."speed_metric",
      b."agent_id",
      b."context_tier",
      b."scenario_id"
    FROM (
      SELECT DISTINCT
        o."artifact_id",
        o."hardware_class",
        o."engine",
        o."backend",
        o."suite",
        o."bundle_version",
        o."scorer_version",
        o."reasoning_mode",
        o."speed_metric",
        COALESCE(o."agent_id", '') AS "agent_id",
        "public"."community_aggregate_context_tier"(o."suite", o."agent_metrics", o."context_size") AS "context_tier",
        "public"."community_aggregate_scenario_id"(o."suite", o."agent_metrics") AS "scenario_id"
      FROM old_rows o
      WHERE o."status" = 'approved'
        AND o."binding_confidence" = 'catalog_matched'
        AND o."speed_tps" IS NOT NULL
        AND lower(btrim(o."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        AND lower(btrim(o."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
    ) b
    ORDER BY
      "public"."community_aggregate_bucket_lock_key"(
        b."artifact_id", b."hardware_class", b."engine", b."backend",
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
      ),
      b."artifact_id", b."hardware_class", b."engine", b."backend",
      b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
  LOOP
    PERFORM "public"."refresh_community_aggregate_bucket"(
      v_bucket."artifact_id",
      v_bucket."hardware_class",
      v_bucket."engine",
      v_bucket."backend",
      v_bucket."suite",
      v_bucket."bundle_version",
      v_bucket."scorer_version",
      v_bucket."reasoning_mode",
      v_bucket."speed_metric",
      v_bucket."agent_id",
      v_bucket."context_tier",
      v_bucket."scenario_id"
    );
  END LOOP;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_bucket record;
BEGIN
  FOR v_bucket IN
    SELECT
      b."artifact_id",
      b."hardware_class",
      b."engine",
      b."backend",
      b."suite",
      b."bundle_version",
      b."scorer_version",
      b."reasoning_mode",
      b."speed_metric",
      b."agent_id",
      b."context_tier",
      b."scenario_id"
    FROM (
      SELECT DISTINCT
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
        "public"."community_aggregate_scenario_id"(s."suite", s."agent_metrics") AS "scenario_id"
      FROM "public"."benchmark_submissions" s
      WHERE s."user_id" = NEW."user_id"
        AND s."status" = 'approved'
        AND s."binding_confidence" = 'catalog_matched'
        AND s."speed_tps" IS NOT NULL
        AND lower(btrim(s."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        AND lower(btrim(s."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
    ) b
    ORDER BY
      "public"."community_aggregate_bucket_lock_key"(
        b."artifact_id", b."hardware_class", b."engine", b."backend",
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
      ),
      b."artifact_id", b."hardware_class", b."engine", b."backend",
      b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric", b."agent_id", b."context_tier", b."scenario_id"
  LOOP
    PERFORM "public"."refresh_community_aggregate_bucket"(
      v_bucket."artifact_id",
      v_bucket."hardware_class",
      v_bucket."engine",
      v_bucket."backend",
      v_bucket."suite",
      v_bucket."bundle_version",
      v_bucket."scorer_version",
      v_bucket."reasoning_mode",
      v_bucket."speed_metric",
      v_bucket."agent_id",
      v_bucket."context_tier",
      v_bucket."scenario_id"
    );
  END LOOP;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."public_community_aggregates" AS
SELECT
  "artifact_id",
  "hardware_class",
  "engine",
  "backend",
  "suite",
  "bundle_version",
  "scorer_version",
  "reasoning_mode",
  "speed_metric",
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
  "agent_id",
  "median_agent_metrics",
  "context_tier",
  "scenario_id"
FROM "public"."community_aggregates_cache";--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON FUNCTION "public"."community_aggregate_scenario_id"(text, jsonb) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text, text, integer, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."refresh_community_aggregates"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_insert"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_update"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_delete"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"() FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION "public"."community_aggregate_scenario_id"(text, jsonb) FROM anon;
    REVOKE ALL ON FUNCTION "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text, text, integer, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregates"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_insert"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_update"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_delete"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"() FROM anon;
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION "public"."community_aggregate_scenario_id"(text, jsonb) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text, text, integer, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregates"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_insert"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_update"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_delete"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"() FROM authenticated;
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."refresh_community_aggregates"() TO service_role;
  END IF;
END $$;--> statement-breakpoint
SELECT "public"."refresh_community_aggregates"();
