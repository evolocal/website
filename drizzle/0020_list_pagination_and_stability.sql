DROP INDEX IF EXISTS "community_aggregates_cache_order_idx";--> statement-breakpoint
CREATE INDEX "community_aggregates_cache_order_idx" ON "public"."community_aggregates_cache" USING btree ("sample_count" DESC NULLS FIRST,"artifact_id","hardware_class","engine","backend","suite","bundle_version","reasoning_mode","speed_metric","agent_id","context_tier","scorer_version");--> statement-breakpoint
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
  "context_tier"
FROM "public"."community_aggregates_cache";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_list_queue_items"(
  p_status text DEFAULT 'pending',
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 25,
  p_source_id integer DEFAULT NULL,
  p_item_type text DEFAULT NULL,
  p_q text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_requested_page integer := GREATEST(COALESCE(p_page, 1), 1);
  v_size integer := LEAST(GREATEST(COALESCE(p_page_size, 25), 1), 100);
  v_page integer := 1;
  v_total_pages integer := 1;
  v_offset integer := 0;
  v_pattern text := NULL;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF p_q IS NOT NULL AND length(trim(p_q)) > 0 THEN
    v_pattern := '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  SELECT COUNT(*)::int INTO v_total
  FROM "public"."feed_items" f
  WHERE f."status" = p_status
    AND (p_source_id IS NULL OR f."source_id" = p_source_id)
    AND (p_item_type IS NULL OR f."item_type" = p_item_type)
    AND (v_pattern IS NULL OR f."title" ILIKE v_pattern ESCAPE '\' OR COALESCE(f."title_zh", '') ILIKE v_pattern ESCAPE '\');

  v_total_pages := GREATEST(1, CEIL(v_total::numeric / v_size)::int);
  v_page := LEAST(v_requested_page, v_total_pages);
  v_offset := (v_page - 1) * v_size;

  IF p_status = 'pending' THEN
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rn), '[]'::jsonb) INTO v_items
    FROM (
      SELECT
        ROW_NUMBER() OVER (
          ORDER BY
            CASE f."raw"->'triage'->>'verdict'
              WHEN 'approve' THEN 0
              WHEN 'maybe' THEN 1
              WHEN 'reject' THEN 3
              ELSE 2
            END ASC,
            f."score" DESC,
            f."published_at" DESC NULLS LAST,
            f."id" DESC
        ) AS rn,
        jsonb_build_object(
        'id', f."id",
        'source_id', f."source_id",
        'source_name', s."name",
        'url', f."url",
        'canonical_url', f."canonical_url",
        'title', f."title",
        'title_zh', f."title_zh",
        'excerpt', f."excerpt",
        'summary_zh', f."summary_zh",
        'author', f."author",
        'published_at', f."published_at",
        'item_type', f."item_type",
        'score', f."score",
        'status', f."status",
        'reject_reason', f."reject_reason",
        'is_featured', f."is_featured",
        'approved_at', f."approved_at",
        'decided_at', f."decided_at",
        'raw', f."raw",
        'created_at', f."created_at",
        'updated_at', f."updated_at"
      ) AS row_data
      FROM "public"."feed_items" f
      INNER JOIN "public"."sources" s ON s."id" = f."source_id"
      WHERE f."status" = 'pending'
        AND (p_source_id IS NULL OR f."source_id" = p_source_id)
        AND (p_item_type IS NULL OR f."item_type" = p_item_type)
        AND (v_pattern IS NULL OR f."title" ILIKE v_pattern ESCAPE '\' OR COALESCE(f."title_zh", '') ILIKE v_pattern ESCAPE '\')
      ORDER BY
        CASE f."raw"->'triage'->>'verdict'
          WHEN 'approve' THEN 0
          WHEN 'maybe' THEN 1
          WHEN 'reject' THEN 3
          ELSE 2
        END ASC,
        f."score" DESC,
        f."published_at" DESC NULLS LAST,
        f."id" DESC
      LIMIT v_size OFFSET v_offset
    ) sub;
  ELSE
    SELECT COALESCE(jsonb_agg(row_data ORDER BY rn), '[]'::jsonb) INTO v_items
    FROM (
      SELECT
        ROW_NUMBER() OVER (
          ORDER BY
            f."decided_at" DESC NULLS LAST,
            f."id" DESC
        ) AS rn,
        jsonb_build_object(
        'id', f."id",
        'source_id', f."source_id",
        'source_name', s."name",
        'url', f."url",
        'canonical_url', f."canonical_url",
        'title', f."title",
        'title_zh', f."title_zh",
        'excerpt', f."excerpt",
        'summary_zh', f."summary_zh",
        'author', f."author",
        'published_at', f."published_at",
        'item_type', f."item_type",
        'score', f."score",
        'status', f."status",
        'reject_reason', f."reject_reason",
        'is_featured', f."is_featured",
        'approved_at', f."approved_at",
        'decided_at', f."decided_at",
        'raw', f."raw",
        'created_at', f."created_at",
        'updated_at', f."updated_at"
      ) AS row_data
      FROM "public"."feed_items" f
      INNER JOIN "public"."sources" s ON s."id" = f."source_id"
      WHERE f."status" = p_status
        AND (p_source_id IS NULL OR f."source_id" = p_source_id)
        AND (p_item_type IS NULL OR f."item_type" = p_item_type)
        AND (v_pattern IS NULL OR f."title" ILIKE v_pattern ESCAPE '\' OR COALESCE(f."title_zh", '') ILIKE v_pattern ESCAPE '\')
      ORDER BY
        f."decided_at" DESC NULLS LAST,
        f."id" DESC
      LIMIT v_size OFFSET v_offset
    ) sub;
  END IF;

  RETURN jsonb_build_object('items', v_items, 'total', v_total, 'page', v_page, 'page_size', v_size);
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_list_benchmark_submissions_paged"(
  p_status text DEFAULT 'pending',
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 25,
  p_suite text DEFAULT NULL,
  p_q text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_requested_page integer := GREATEST(COALESCE(p_page, 1), 1);
  v_size integer := LEAST(GREATEST(COALESCE(p_page_size, 25), 1), 100);
  v_page integer := 1;
  v_total_pages integer := 1;
  v_offset integer := 0;
  v_pattern text := NULL;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF p_q IS NOT NULL AND length(trim(p_q)) > 0 THEN
    v_pattern := '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  SELECT COUNT(*)::int INTO v_total
  FROM "public"."benchmark_submissions" b
  INNER JOIN "public"."user_profiles" u ON u."user_id" = b."user_id"
  WHERE b."status" = p_status
    AND (p_suite IS NULL OR b."suite" = p_suite)
    AND (
      v_pattern IS NULL
      OR b."artifact_id" ILIKE v_pattern ESCAPE '\'
      OR b."hardware_label" ILIKE v_pattern ESCAPE '\'
      OR b."engine" ILIKE v_pattern ESCAPE '\'
      OR u."github_login" ILIKE v_pattern ESCAPE '\'
      OR COALESCE(b."payload"->>'model_title', '') ILIKE v_pattern ESCAPE '\'
    );

  v_total_pages := GREATEST(1, CEIL(v_total::numeric / v_size)::int);
  v_page := LEAST(v_requested_page, v_total_pages);
  v_offset := (v_page - 1) * v_size;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY rn), '[]'::jsonb) INTO v_items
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
        'category_scores', b."category_scores",
        'agent_id', b."agent_id",
        'agent_metrics', b."agent_metrics"
      ) AS row_data
    FROM "public"."benchmark_submissions" b
    INNER JOIN "public"."user_profiles" u ON u."user_id" = b."user_id"
    WHERE b."status" = p_status
      AND (p_suite IS NULL OR b."suite" = p_suite)
      AND (
        v_pattern IS NULL
        OR b."artifact_id" ILIKE v_pattern ESCAPE '\'
        OR b."hardware_label" ILIKE v_pattern ESCAPE '\'
        OR b."engine" ILIKE v_pattern ESCAPE '\'
        OR u."github_login" ILIKE v_pattern ESCAPE '\'
        OR COALESCE(b."payload"->>'model_title', '') ILIKE v_pattern ESCAPE '\'
      )
    ORDER BY b."created_at" DESC, b."id" DESC
    LIMIT v_size OFFSET v_offset
  ) sub;

  RETURN jsonb_build_object('items', v_items, 'total', v_total, 'page', v_page, 'page_size', v_size);
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_bulk_update_queue_items"(
  p_source_status text,
  p_target_status text,
  p_source_id integer DEFAULT NULL,
  p_item_type text DEFAULT NULL,
  p_q text DEFAULT NULL,
  p_exclude_ids integer[] DEFAULT ARRAY[]::integer[]
)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_pattern text := NULL;
  v_now timestamptz := now();
  v_count integer := 0;
BEGIN
  IF p_q IS NOT NULL AND length(trim(p_q)) > 0 THEN
    v_pattern := '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  WITH updated AS (
    UPDATE "public"."feed_items" f
    SET
      "status" = p_target_status,
      "decided_at" = CASE WHEN p_target_status = 'pending' THEN NULL ELSE v_now END,
      "approved_at" = CASE WHEN p_target_status = 'approved' THEN v_now ELSE f."approved_at" END,
      "updated_at" = v_now
    WHERE f."status" = p_source_status
      AND (p_source_id IS NULL OR f."source_id" = p_source_id)
      AND (p_item_type IS NULL OR f."item_type" = p_item_type)
      AND (v_pattern IS NULL OR f."title" ILIKE v_pattern ESCAPE '\' OR COALESCE(f."title_zh", '') ILIKE v_pattern ESCAPE '\')
      AND (p_exclude_ids IS NULL OR cardinality(p_exclude_ids) = 0 OR NOT (f."id" = ANY(p_exclude_ids)))
    RETURNING f."id"
  )
  SELECT COUNT(*)::int INTO v_count FROM updated;

  RETURN v_count;
END;
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."admin_list_benchmark_submissions_paged"(text, integer, integer, text, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."admin_bulk_update_queue_items"(text, text, integer, text, text, integer[]) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."admin_list_benchmark_submissions_paged"(text, integer, integer, text, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."admin_bulk_update_queue_items"(text, text, integer, text, text, integer[]) FROM anon;
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."admin_list_benchmark_submissions_paged"(text, integer, integer, text, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."admin_bulk_update_queue_items"(text, text, integer, text, text, integer[]) FROM authenticated;
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT ON TABLE "public"."public_community_aggregates" TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."admin_list_benchmark_submissions_paged"(text, integer, integer, text, text) TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."admin_bulk_update_queue_items"(text, text, integer, text, text, integer[]) TO service_role;
  END IF;
END $$;
