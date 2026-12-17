ALTER TABLE "benchmark_submissions" ADD COLUMN "category_scores" jsonb;--> statement-breakpoint
ALTER TABLE "benchmark_submissions" ADD CONSTRAINT "benchmark_submissions_category_scores_object_check" CHECK ("benchmark_submissions"."category_scores" is null or jsonb_typeof("benchmark_submissions"."category_scores") = 'object');--> statement-breakpoint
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
  IF NEW."speed_metric" = 'decode_tps' THEN
    NEW."decode_tps" := COALESCE(NEW."decode_tps", NEW."speed_tps");
  ELSIF NEW."speed_metric" = 'output_tps' THEN
    NEW."output_tps" := COALESCE(NEW."output_tps", NEW."speed_tps");
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
UPDATE "public"."benchmark_submissions"
SET "category_scores" = "payload"->'category_scores'
WHERE "category_scores" IS NULL
  AND jsonb_typeof("payload"->'category_scores') = 'object'
  AND "payload"->'category_scores' <> '{}'::jsonb;--> statement-breakpoint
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
  s."category_scores"
FROM "public"."benchmark_submissions" s
JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
WHERE s."status" = 'approved' AND p."trust_level" <> 'blocked';--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."public_community_aggregates" AS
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
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY (
            CASE
              WHEN jsonb_typeof(s."category_scores"->'os_windows'->'pass_rate') = 'number'
              THEN (s."category_scores"->'os_windows'->>'pass_rate')::double precision
              ELSE NULL
            END
          )
        ) FILTER (WHERE jsonb_typeof(s."category_scores"->'os_windows'->'pass_rate') = 'number'),
        'os_linux',
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY (
            CASE
              WHEN jsonb_typeof(s."category_scores"->'os_linux'->'pass_rate') = 'number'
              THEN (s."category_scores"->'os_linux'->>'pass_rate')::double precision
              ELSE NULL
            END
          )
        ) FILTER (WHERE jsonb_typeof(s."category_scores"->'os_linux'->'pass_rate') = 'number'),
        'os_macos',
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY (
            CASE
              WHEN jsonb_typeof(s."category_scores"->'os_macos'->'pass_rate') = 'number'
              THEN (s."category_scores"->'os_macos'->>'pass_rate')::double precision
              ELSE NULL
            END
          )
        ) FILTER (WHERE jsonb_typeof(s."category_scores"->'os_macos'->'pass_rate') = 'number')
      )
    ),
    '{}'::jsonb
  ) AS "median_category_pass_rates"
FROM "public"."benchmark_submissions" s
JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
WHERE s."status" = 'approved'
  AND s."binding_confidence" = 'catalog_matched'
  AND p."trust_level" <> 'blocked'
  AND s."speed_tps" IS NOT NULL
GROUP BY
  s."artifact_id",
  s."hardware_class",
  s."engine",
  s."backend",
  s."suite",
  s."bundle_version",
  s."scorer_version",
  s."reasoning_mode",
  s."speed_metric";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_list_benchmark_submissions"(
  p_status text DEFAULT 'pending',
  p_limit integer DEFAULT 100
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE(jsonb_agg(row_data ORDER BY rn), '[]'::jsonb)
  FROM (
    SELECT
      ROW_NUMBER() OVER (ORDER BY b."created_at" DESC, b."id" DESC) AS rn,
      jsonb_build_object(
      'id', b."id",
      'user_id', b."user_id",
      'github_login', u."github_login",
      'trust_level', u."trust_level",
      'artifact_id', b."artifact_id",
      'binding_confidence', b."binding_confidence",
      'engine', b."engine",
      'backend', b."backend",
      'suite', b."suite",
      'bundle_version', b."bundle_version",
      'scorer_version', b."scorer_version",
      'reasoning_mode', b."reasoning_mode",
      'speed_metric', b."speed_metric",
      'speed_tps', b."speed_tps",
      'passed', b."passed",
      'total', b."total",
      'pass_rate', b."pass_rate",
      'hardware_label', b."hardware_label",
      'hardware_class', b."hardware_class",
      'visibility', b."visibility",
      'note', b."note",
      'status', b."status",
      'reject_reason', b."reject_reason",
      'reviewed_at', b."reviewed_at",
      'created_at', b."created_at",
      'category_scores', b."category_scores"
    ) AS row_data
    FROM "public"."benchmark_submissions" b
    INNER JOIN "public"."user_profiles" u ON u."user_id" = b."user_id"
    WHERE b."status" = p_status
    ORDER BY b."created_at" DESC, b."id" DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200)
  ) sub;
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON FUNCTION "public"."fill_submission_report_metrics"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."admin_list_benchmark_submissions"(text, integer) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION "public"."fill_submission_report_metrics"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."admin_list_benchmark_submissions"(text, integer) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION "public"."fill_submission_report_metrics"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."admin_list_benchmark_submissions"(text, integer) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION "public"."admin_list_benchmark_submissions"(text, integer) TO service_role;
  END IF;
END $$;
