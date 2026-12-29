CREATE INDEX IF NOT EXISTS "community_aggregates_cache_suite_hw_idx" ON "public"."community_aggregates_cache" USING btree ("suite", "hardware_class", "median_pass_rate" DESC NULLS LAST, "median_tps" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "benchmark_submissions_public_suite_verified_idx" ON "public"."benchmark_submissions" USING btree ("suite", (coalesce("reviewed_at", "created_at")) DESC, "id" DESC NULLS FIRST) WHERE "benchmark_submissions"."status" = 'approved' AND "benchmark_submissions"."suite" <> 'zh-svg-pelican';--> statement-breakpoint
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
  s."launch_config",
  s."agent_id",
  s."agent_metrics",
  CASE
    WHEN jsonb_typeof(s."payload"->'hardware_spec') = 'object'
    THEN s."payload"->'hardware_spec'
    ELSE NULL
  END AS "hardware_spec"
FROM "public"."benchmark_submissions" s
JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
WHERE s."status" = 'approved' AND p."trust_level" <> 'blocked';
