ALTER TABLE "feedback_tickets" ADD COLUMN "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback_tickets" ADD CONSTRAINT "feedback_tickets_attachments_array_check" CHECK (jsonb_typeof("feedback_tickets"."attachments") = 'array' and jsonb_array_length("feedback_tickets"."attachments") <= 3);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."rollback_feedback_ticket"(
  p_user_id uuid,
  p_ticket_id bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_deleted boolean := false;
BEGIN
  PERFORM 1
  FROM "public"."user_profiles"
  WHERE "user_id" = p_user_id
  FOR UPDATE;

  DELETE FROM "public"."feedback_tickets"
  WHERE "id" = p_ticket_id
    AND "user_id" = p_user_id;
  v_deleted := FOUND;

  IF v_deleted THEN
    DELETE FROM "public"."feedback_rate_events"
    WHERE "id" = (
      SELECT "id"
      FROM "public"."feedback_rate_events"
      WHERE "user_id" = p_user_id
        AND "created_at" >= now() - interval '5 minutes'
      ORDER BY "created_at" DESC, "id" DESC
      LIMIT 1
    );
  END IF;

  RETURN v_deleted;
END;
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON FUNCTION "public"."rollback_feedback_ticket"(uuid, bigint) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION "public"."rollback_feedback_ticket"(uuid, bigint) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION "public"."rollback_feedback_ticket"(uuid, bigint) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION "public"."rollback_feedback_ticket"(uuid, bigint) TO service_role;
  END IF;

  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION "public"."delete_my_feedback_ticket"(p_id bigint)
      RETURNS boolean
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $body$
      DECLARE
        v_uid uuid := auth.uid();
        v_attachments jsonb;
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
        END IF;

        SELECT "attachments" INTO v_attachments
        FROM "public"."feedback_tickets"
        WHERE "id" = p_id AND "user_id" = v_uid
        FOR UPDATE;

        IF NOT FOUND THEN
          RETURN false;
        END IF;

        IF jsonb_typeof(v_attachments) = 'array' AND jsonb_array_length(v_attachments) > 0 THEN
          RAISE EXCEPTION 'attachments_require_edge_delete' USING ERRCODE = '42501';
        END IF;

        DELETE FROM "public"."feedback_tickets"
        WHERE "id" = p_id AND "user_id" = v_uid;

        RETURN FOUND;
      END;
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION "public"."delete_my_feedback_ticket"(bigint) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION "public"."delete_my_feedback_ticket"(bigint) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      GRANT EXECUTE ON FUNCTION "public"."delete_my_feedback_ticket"(bigint) TO authenticated;
    END IF;
  END IF;

  IF to_regclass('storage.buckets') IS NOT NULL
    AND to_regclass('storage.objects') IS NOT NULL
    AND to_regprocedure('auth.uid()') IS NOT NULL
    AND to_regprocedure('storage.foldername(text)') IS NOT NULL
  THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'feedback-attachments',
      'feedback-attachments',
      false,
      5242880,
      ARRAY['image/png', 'image/jpeg', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE
    SET
      public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
      AND NOT EXISTS (
        SELECT 1
        FROM pg_policies
        WHERE schemaname = 'storage'
          AND tablename = 'objects'
          AND policyname = 'feedback_attachments_self_select'
      )
    THEN
      EXECUTE $pol$
        CREATE POLICY "feedback_attachments_self_select"
        ON storage.objects
        FOR SELECT
        TO authenticated
        USING (
          bucket_id = 'feedback-attachments'
          AND (storage.foldername(name))[1] = auth.uid()::text
        )
      $pol$;
    END IF;
  END IF;
END $$;
