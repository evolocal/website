ALTER TABLE "benchmark_submissions" ADD COLUMN "launch_config" jsonb;--> statement-breakpoint
ALTER TABLE "benchmark_submissions" ADD CONSTRAINT "benchmark_submissions_launch_config_object_check" CHECK ("benchmark_submissions"."launch_config" is null or jsonb_typeof("benchmark_submissions"."launch_config") = 'object');--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ADD COLUMN "recommended_launch_config" jsonb;--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ADD CONSTRAINT "community_aggregates_cache_recommended_launch_config_check" CHECK ("community_aggregates_cache"."recommended_launch_config" is null or jsonb_typeof("community_aggregates_cache"."recommended_launch_config") = 'object');--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fill_submission_report_metrics"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  NEW."peak_gpu_mem_bytes" := COALESCE(NEW."peak_gpu_mem_bytes", NULLIF(NEW."payload"->>'peak_gpu_mem_bytes', '')::bigint);
  NEW."decode_tps" := COALESCE(NEW."decode_tps", NULLIF(NEW."payload"->>'decode_tps', '')::double precision);
  NEW."output_tps" := COALESCE(NEW."output_tps", NULLIF(NEW."payload"->>'output_tps', '')::double precision);
  NEW."latency_p50_ms" := COALESCE(NEW."latency_p50_ms", NULLIF(NEW."payload"->>'latency_p50_ms', '')::double precision);
  NEW."latency_p95_ms" := COALESCE(NEW."latency_p95_ms", NULLIF(NEW."payload"->>'latency_p95_ms', '')::double precision);
  NEW."context_size" := COALESCE(NEW."context_size", NULLIF(NEW."payload"->>'context_size', '')::integer);
  IF NEW."category_scores" = '{}'::jsonb THEN
    NEW."category_scores" := NULL;
  END IF;
  IF NEW."category_scores" IS NULL
    AND jsonb_typeof(NEW."payload"->'category_scores') = 'object'
    AND NEW."payload"->'category_scores' <> '{}'::jsonb
  THEN
    NEW."category_scores" := NEW."payload"->'category_scores';
  END IF;
  IF NEW."launch_config" = '{}'::jsonb THEN
    NEW."launch_config" := NULL;
  END IF;
  IF NEW."launch_config" IS NULL
    AND jsonb_typeof(NEW."payload"->'launch_config') = 'object'
    AND NEW."payload"->'launch_config' <> '{}'::jsonb
  THEN
    NEW."launch_config" := NEW."payload"->'launch_config';
  END IF;
  IF NEW."speed_metric" = 'decode_tps' THEN
    NEW."decode_tps" := COALESCE(NEW."decode_tps", NEW."speed_tps");
  ELSIF NEW."speed_metric" = 'output_tps' THEN
    NEW."output_tps" := COALESCE(NEW."output_tps", NEW."speed_tps");
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
UPDATE "public"."benchmark_submissions"
SET "launch_config" = "payload"->'launch_config'
WHERE "launch_config" IS NULL
  AND jsonb_typeof("payload"->'launch_config') = 'object'
  AND "payload"->'launch_config' <> '{}'::jsonb;--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."public_benchmark_submissions" AS
SELECT
  s."id",
  s."artifact_id",
  s."engine",
  s."backend",
  s."suite",
  s."bundle_version",
  s."scorer_version",
  s."reasoning_mode",
  s."speed_metric",
  s."speed_tps",
  s."passed",
  s."total",
  s."pass_rate",
  s."peak_mem_bytes",
  s."hardware_label",
  s."hardware_class",
  s."visibility",
  CASE WHEN s."visibility" = 'public' THEN p."github_login" ELSE NULL END AS "submitter_login",
  CASE WHEN s."visibility" = 'public' THEN p."avatar_url" ELSE NULL END AS "submitter_avatar_url",
  COALESCE(s."reviewed_at", s."created_at") AS "verified_at",
  s."created_at",
  s."peak_gpu_mem_bytes",
  s."decode_tps",
  s."output_tps",
  s."latency_p50_ms",
  s."latency_p95_ms",
  s."context_size",
  NULLIF(btrim(s."payload"->>'model_title'), '') AS "model_title",
  NULLIF(btrim(s."payload"->>'model_quantization'), '') AS "model_quantization",
  NULLIF(btrim(s."payload"->>'model_publisher'), '') AS "model_publisher",
  s."category_scores",
  s."launch_config"
FROM "public"."benchmark_submissions" s
JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
WHERE s."status" = 'approved' AND p."trust_level" <> 'blocked';--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."refresh_community_aggregate_bucket"(
  p_artifact_id text,
  p_hardware_class text,
  p_engine text,
  p_backend text,
  p_suite text,
  p_bundle_version text,
  p_scorer_version text,
  p_reasoning_mode text,
  p_speed_metric text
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
      p_speed_metric
    )
  );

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
    "recommended_launch_config"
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
            FILTER (WHERE jsonb_typeof(s."category_scores"->'structured'->'pass_rate') = 'number')
        )
      ),
      '{}'::jsonb
    ) AS "median_category_pass_rates",
    (
      SELECT best."launch_config"
      FROM "public"."benchmark_submissions" best
      JOIN "public"."user_profiles" bp ON bp."user_id" = best."user_id"
      WHERE best."status" = 'approved'
        AND best."binding_confidence" = 'catalog_matched'
        AND bp."trust_level" <> 'blocked'
        AND best."speed_tps" IS NOT NULL
        AND lower(btrim(best."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        AND lower(btrim(best."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        AND best."launch_config" IS NOT NULL
        AND best."artifact_id" = p_artifact_id
        AND best."hardware_class" = p_hardware_class
        AND best."engine" = p_engine
        AND best."backend" = p_backend
        AND best."suite" = p_suite
        AND best."bundle_version" = p_bundle_version
        AND best."scorer_version" = p_scorer_version
        AND best."reasoning_mode" = p_reasoning_mode
        AND best."speed_metric" = p_speed_metric
      ORDER BY
        best."pass_rate" DESC NULLS LAST,
        best."speed_tps" DESC NULLS LAST,
        COALESCE(best."reviewed_at", best."created_at") DESC,
        best."id" DESC
      LIMIT 1
    ) AS "recommended_launch_config"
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
  GROUP BY
    s."artifact_id",
    s."hardware_class",
    s."engine",
    s."backend",
    s."suite",
    s."bundle_version",
    s."scorer_version",
    s."reasoning_mode",
    s."speed_metric"
  ON CONFLICT (
    "artifact_id",
    "hardware_class",
    "engine",
    "backend",
    "suite",
    "bundle_version",
    "scorer_version",
    "reasoning_mode",
    "speed_metric"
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
    "recommended_launch_config" = EXCLUDED."recommended_launch_config";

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
      AND "speed_metric" = p_speed_metric;
  END IF;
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
  "recommended_launch_config"
FROM "public"."community_aggregates_cache";--> statement-breakpoint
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
      b."speed_metric"
    FROM (
      SELECT
        s."artifact_id", s."hardware_class", s."engine", s."backend",
        s."suite", s."bundle_version", s."scorer_version", s."reasoning_mode", s."speed_metric"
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
        c."suite", c."bundle_version", c."scorer_version", c."reasoning_mode", c."speed_metric"
      FROM "public"."community_aggregates_cache" c
    ) b
    ORDER BY
      b."artifact_id", b."hardware_class", b."engine", b."backend",
      b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric"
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
      v_bucket."speed_metric"
    );
  END LOOP;
END;
$$;--> statement-breakpoint
SELECT "public"."refresh_community_aggregates"();

