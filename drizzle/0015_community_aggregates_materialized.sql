CREATE TABLE "community_aggregates_cache" (
	"artifact_id" text NOT NULL,
	"hardware_class" text NOT NULL,
	"engine" text NOT NULL,
	"backend" text NOT NULL,
	"suite" text NOT NULL,
	"bundle_version" text NOT NULL,
	"scorer_version" text NOT NULL,
	"reasoning_mode" text NOT NULL,
	"speed_metric" text NOT NULL,
	"median_tps" double precision NOT NULL,
	"p25_tps" double precision NOT NULL,
	"p75_tps" double precision NOT NULL,
	"median_pass_rate" double precision,
	"sample_count" integer NOT NULL,
	"contributor_count" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"median_peak_mem_bytes" double precision,
	"median_peak_gpu_mem_bytes" double precision,
	"median_latency_p50_ms" double precision,
	"median_category_pass_rates" jsonb,
	CONSTRAINT "community_aggregates_cache_pkey" PRIMARY KEY("artifact_id","hardware_class","engine","backend","suite","bundle_version","scorer_version","reasoning_mode","speed_metric")
);
--> statement-breakpoint
ALTER TABLE "community_aggregates_cache" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "community_aggregates_cache_order_idx" ON "community_aggregates_cache" USING btree ("sample_count" DESC NULLS FIRST,"artifact_id","hardware_class","engine","backend","suite","bundle_version","reasoning_mode","speed_metric");--> statement-breakpoint
CREATE INDEX "benchmark_submissions_public_verified_idx" ON "benchmark_submissions" USING btree ((coalesce("reviewed_at", "created_at")) DESC,"id" DESC NULLS FIRST) WHERE "benchmark_submissions"."status" = 'approved' and "benchmark_submissions"."suite" <> 'zh-svg-pelican';--> statement-breakpoint
CREATE INDEX "benchmark_submissions_pelican_verified_idx" ON "benchmark_submissions" USING btree ((coalesce("reviewed_at", "created_at")) DESC,"id" DESC NULLS FIRST) WHERE "benchmark_submissions"."status" = 'approved' and "benchmark_submissions"."suite" = 'zh-svg-pelican';--> statement-breakpoint
CREATE INDEX "benchmark_submissions_agg_bucket_idx" ON "benchmark_submissions" USING btree ("artifact_id","hardware_class","engine","backend","suite","bundle_version","scorer_version","reasoning_mode","speed_metric") WHERE "benchmark_submissions"."status" = 'approved' and "benchmark_submissions"."binding_confidence" = 'catalog_matched' and "benchmark_submissions"."speed_tps" is not null and lower(btrim("benchmark_submissions"."hardware_class")) not in ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware') and lower(btrim("benchmark_submissions"."hardware_label")) not in ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware');--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."extract_category_pass_rate"(
  p_scores jsonb,
  p_key text
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_scores->p_key->'pass_rate') = 'number'
    THEN (p_scores->p_key->>'pass_rate')::double precision
    ELSE NULL
  END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."community_aggregate_bucket_lock_key"(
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
      p_speed_metric
    )
  );
$$;--> statement-breakpoint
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

  -- Serialize concurrent writes to the same aggregate bucket before reading benchmark_submissions
  -- so READ COMMITTED transactions cannot overwrite newer committed rows with a stale snapshot.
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
    "median_category_pass_rates"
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
    ) AS "median_category_pass_rates"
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
    "median_category_pass_rates" = EXCLUDED."median_category_pass_rates";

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
CREATE OR REPLACE FUNCTION "public"."refresh_community_aggregates"()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  -- EXCLUSIVE lock serializes full rebuilds against bucket writers while keeping SELECT
  -- on public_community_aggregates non-blocking (ACCESS SHARE does not conflict with EXCLUSIVE).
  LOCK TABLE "public"."community_aggregates_cache" IN EXCLUSIVE MODE;

  DELETE FROM "public"."community_aggregates_cache";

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
    "median_category_pass_rates"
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
    ) AS "median_category_pass_rates"
  FROM "public"."benchmark_submissions" s
  JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
  WHERE s."status" = 'approved'
    AND s."binding_confidence" = 'catalog_matched'
    AND p."trust_level" <> 'blocked'
    AND s."speed_tps" IS NOT NULL
    AND lower(btrim(s."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
    AND lower(btrim(s."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
  GROUP BY
    s."artifact_id",
    s."hardware_class",
    s."engine",
    s."backend",
    s."suite",
    s."bundle_version",
    s."scorer_version",
    s."reasoning_mode",
    s."speed_metric";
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
  -- Serialize with concurrent user_profiles.trust_level updates before refreshing buckets.
  -- Lock order: user_profiles(user_id ASC) -> bucket advisory lock.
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
      b."speed_metric"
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
        n."speed_metric"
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
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric"
      ),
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
  -- Serialize with concurrent user_profiles.trust_level updates whenever rows gain or retain
  -- aggregate eligibility so a concurrent block cannot miss newly approved buckets.
  -- Lock order: user_profiles(user_id ASC) -> bucket advisory lock.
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
        n."artifact_id" AS new_artifact_id,
        n."hardware_class" AS new_hardware_class,
        n."engine" AS new_engine,
        n."backend" AS new_backend,
        n."suite" AS new_suite,
        n."bundle_version" AS new_bundle_version,
        n."scorer_version" AS new_scorer_version,
        n."reasoning_mode" AS new_reasoning_mode,
        n."speed_metric" AS new_speed_metric,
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
        old_speed_metric AS "speed_metric"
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
        new_speed_metric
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
      b."speed_metric"
    FROM affected_buckets b
    ORDER BY
      "public"."community_aggregate_bucket_lock_key"(
        b."artifact_id", b."hardware_class", b."engine", b."backend",
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric"
      ),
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
      b."speed_metric"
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
        o."speed_metric"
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
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric"
      ),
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
      b."speed_metric"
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
        s."speed_metric"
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
        b."suite", b."bundle_version", b."scorer_version", b."reasoning_mode", b."speed_metric"
      ),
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
  RETURN NULL;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "benchmark_submissions_sync_aggregates_insert" ON "public"."benchmark_submissions";--> statement-breakpoint
CREATE TRIGGER "benchmark_submissions_sync_aggregates_insert"
AFTER INSERT ON "public"."benchmark_submissions"
REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT
EXECUTE FUNCTION "public"."sync_community_aggregates_on_submission_insert"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "benchmark_submissions_sync_aggregates_update" ON "public"."benchmark_submissions";--> statement-breakpoint
CREATE TRIGGER "benchmark_submissions_sync_aggregates_update"
AFTER UPDATE ON "public"."benchmark_submissions"
REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
FOR EACH STATEMENT
EXECUTE FUNCTION "public"."sync_community_aggregates_on_submission_update"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "benchmark_submissions_sync_aggregates_delete" ON "public"."benchmark_submissions";--> statement-breakpoint
CREATE TRIGGER "benchmark_submissions_sync_aggregates_delete"
AFTER DELETE ON "public"."benchmark_submissions"
REFERENCING OLD TABLE AS old_rows
FOR EACH STATEMENT
EXECUTE FUNCTION "public"."sync_community_aggregates_on_submission_delete"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "user_profiles_sync_aggregates_trust_update" ON "public"."user_profiles";--> statement-breakpoint
CREATE TRIGGER "user_profiles_sync_aggregates_trust_update"
AFTER UPDATE OF "trust_level" ON "public"."user_profiles"
FOR EACH ROW
WHEN ((OLD."trust_level" = 'blocked') IS DISTINCT FROM (NEW."trust_level" = 'blocked'))
EXECUTE FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"();--> statement-breakpoint
SELECT "public"."refresh_community_aggregates"();--> statement-breakpoint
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
  "median_category_pass_rates"
FROM "public"."community_aggregates_cache";--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON TABLE "public"."community_aggregates_cache" FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."extract_category_pass_rate"(jsonb, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."refresh_community_aggregates"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_insert"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_update"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_delete"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"() FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "public"."community_aggregates_cache" FROM anon;
    REVOKE ALL ON FUNCTION "public"."extract_category_pass_rate"(jsonb, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregates"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_insert"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_update"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_delete"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"() FROM anon;
    REVOKE ALL ON TABLE "public"."public_community_aggregates" FROM anon;
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "public"."community_aggregates_cache" FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."extract_category_pass_rate"(jsonb, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."community_aggregate_bucket_lock_key"(text, text, text, text, text, text, text, text, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregates"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_insert"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_update"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_submission_delete"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."sync_community_aggregates_on_profile_trust_update"() FROM authenticated;
    REVOKE ALL ON TABLE "public"."public_community_aggregates" FROM authenticated;
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."refresh_community_aggregates"() TO service_role;
  END IF;
END $$;
