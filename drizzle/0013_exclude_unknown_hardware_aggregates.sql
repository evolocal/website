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
  AND lower(btrim(s."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
  AND lower(btrim(s."hardware_label")) NOT IN ('', 'unknown', 'unknown hardware', 'unknown-hardware', 'unknown_hardware')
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
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO authenticated;
  END IF;
END $$;
