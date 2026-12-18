DROP FUNCTION IF EXISTS "public"."admin_next_topic_sort_order"();--> statement-breakpoint
DROP TABLE "topics" CASCADE;--> statement-breakpoint
DROP INDEX "feed_items_topic_slugs_idx";--> statement-breakpoint
DROP INDEX "tools_topic_slugs_idx";--> statement-breakpoint
UPDATE "sources"
SET "min_score" = GREATEST(0, "min_score" - jsonb_array_length("topic_hints"))
WHERE "min_score" IS NOT NULL
  AND jsonb_typeof("topic_hints") = 'array'
  AND jsonb_array_length("topic_hints") > 0;--> statement-breakpoint
ALTER TABLE "feed_items" DROP COLUMN "topic_slugs";--> statement-breakpoint
ALTER TABLE "sources" DROP COLUMN "topic_hints";--> statement-breakpoint
ALTER TABLE "tools" DROP COLUMN "topic_slugs";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_list_queue_items"(
  p_status text DEFAULT 'pending',
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 20,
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
  v_page integer := GREATEST(COALESCE(p_page, 1), 1);
  v_size integer := LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100);
  v_offset integer := (v_page - 1) * v_size;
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

  RETURN jsonb_build_object('items', v_items, 'total', v_total);
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_get_queue_item"(p_id integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog
AS $$
  SELECT jsonb_build_object(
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
  )
  FROM "public"."feed_items" f
  INNER JOIN "public"."sources" s ON s."id" = f."source_id"
  WHERE f."id" = p_id
  LIMIT 1;
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."admin_get_queue_item"(integer) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) FROM anon;
    REVOKE ALL ON FUNCTION "public"."admin_get_queue_item"(integer) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."admin_get_queue_item"(integer) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION "public"."admin_list_queue_items"(text, integer, integer, integer, text, text) TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."admin_get_queue_item"(integer) TO service_role;
  END IF;
END $$;
