CREATE TABLE "feedback_rate_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "feedback_rate_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "feedback_rate_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "feedback_tickets" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "feedback_tickets_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"schema_version" text DEFAULT 'feedback-ticket.v1' NOT NULL,
	"source" text NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"error_code" text DEFAULT '' NOT NULL,
	"app_version" text DEFAULT '' NOT NULL,
	"os_platform" text DEFAULT '' NOT NULL,
	"hardware_label" text DEFAULT '' NOT NULL,
	"hardware_class" text DEFAULT '' NOT NULL,
	"diagnostics" jsonb,
	"admin_reply" text DEFAULT '' NOT NULL,
	"admin_replied_at" timestamp with time zone,
	"admin_replied_by" text,
	"github_issue_repo" text,
	"github_issue_number" integer,
	"github_issue_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_tickets_source_check" CHECK ("feedback_tickets"."source" in ('studio', 'cli', 'web')),
	CONSTRAINT "feedback_tickets_category_check" CHECK ("feedback_tickets"."category" in ('bug', 'feature', 'model_request', 'other')),
	CONSTRAINT "feedback_tickets_status_check" CHECK ("feedback_tickets"."status" in ('open', 'investigating', 'resolved', 'closed')),
	CONSTRAINT "feedback_tickets_title_len_check" CHECK (char_length(trim("feedback_tickets"."title")) between 1 and 140),
	CONSTRAINT "feedback_tickets_description_len_check" CHECK (char_length("feedback_tickets"."description") <= 4000),
	CONSTRAINT "feedback_tickets_error_code_len_check" CHECK (char_length("feedback_tickets"."error_code") <= 120),
	CONSTRAINT "feedback_tickets_app_version_len_check" CHECK (char_length("feedback_tickets"."app_version") <= 64),
	CONSTRAINT "feedback_tickets_os_platform_len_check" CHECK (char_length("feedback_tickets"."os_platform") <= 64),
	CONSTRAINT "feedback_tickets_hardware_label_len_check" CHECK (char_length("feedback_tickets"."hardware_label") <= 160),
	CONSTRAINT "feedback_tickets_hardware_class_len_check" CHECK (char_length("feedback_tickets"."hardware_class") <= 120),
	CONSTRAINT "feedback_tickets_admin_reply_len_check" CHECK (char_length("feedback_tickets"."admin_reply") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "feedback_tickets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "feedback_rate_events" ADD CONSTRAINT "feedback_rate_events_user_id_user_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_rate_events_user_created_idx" ON "feedback_rate_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "feedback_tickets" ADD CONSTRAINT "feedback_tickets_user_id_user_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_tickets_user_created_idx" ON "feedback_tickets" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "feedback_tickets_status_created_idx" ON "feedback_tickets" USING btree ("status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "feedback_tickets_error_code_created_idx" ON "feedback_tickets" USING btree ("error_code","created_at" DESC NULLS LAST) WHERE "feedback_tickets"."error_code" <> '';--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."touch_feedback_updated_at"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "feedback_tickets_touch_updated_at"
BEFORE UPDATE ON "public"."feedback_tickets"
FOR EACH ROW EXECUTE FUNCTION "public"."touch_feedback_updated_at"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."ingest_feedback_ticket"(
  p_user_id uuid,
  p_payload jsonb,
  p_hourly_limit integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_trust text;
  v_recent integer;
  v_diagnostics jsonb;
  v_inserted record;
BEGIN
  -- Serialize concurrent feedback submissions per account via row lock on user_profiles.
  SELECT "trust_level" INTO v_trust
  FROM "public"."user_profiles"
  WHERE "user_id" = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'error', 'error', 'profile_unavailable', 'http_status', 403);
  END IF;

  IF v_trust = 'blocked' THEN
    RETURN jsonb_build_object('outcome', 'error', 'error', 'account_blocked', 'http_status', 403);
  END IF;

  DELETE FROM "public"."feedback_rate_events"
  WHERE "user_id" = p_user_id
    AND "created_at" < now() - interval '1 hour';

  SELECT count(*)::int INTO v_recent
  FROM "public"."feedback_rate_events"
  WHERE "user_id" = p_user_id
    AND "created_at" >= now() - interval '1 hour';

  IF v_recent >= p_hourly_limit THEN
    RETURN jsonb_build_object(
      'outcome', 'error',
      'error', 'rate_limit_exceeded',
      'limit_per_hour', p_hourly_limit,
      'http_status', 429
    );
  END IF;

  v_diagnostics := CASE
    WHEN jsonb_typeof(p_payload->'diagnostics') = 'object' THEN p_payload->'diagnostics'
    ELSE NULL
  END;

  INSERT INTO "public"."feedback_tickets" (
    "user_id",
    "schema_version",
    "source",
    "category",
    "title",
    "description",
    "status",
    "error_code",
    "app_version",
    "os_platform",
    "hardware_label",
    "hardware_class",
    "diagnostics"
  ) VALUES (
    p_user_id,
    COALESCE(NULLIF(p_payload->>'schema_version', ''), 'feedback-ticket.v1'),
    p_payload->>'source',
    p_payload->>'category',
    p_payload->>'title',
    COALESCE(p_payload->>'description', ''),
    'open',
    COALESCE(p_payload->>'error_code', ''),
    COALESCE(p_payload->>'app_version', ''),
    COALESCE(p_payload->>'os_platform', ''),
    COALESCE(p_payload->>'hardware_label', ''),
    COALESCE(p_payload->>'hardware_class', ''),
    v_diagnostics
  )
  RETURNING "id", "status" INTO v_inserted;

  INSERT INTO "public"."feedback_rate_events" ("user_id")
  VALUES (p_user_id);

  RETURN jsonb_build_object(
    'outcome', 'created',
    'ticket_id', v_inserted."id",
    'status', v_inserted."status",
    'http_status', 201
  );
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."admin_feedback_counts"()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog
AS $$
  SELECT jsonb_build_object(
    'open', COALESCE(COUNT(*) FILTER (WHERE "status" = 'open'), 0),
    'investigating', COALESCE(COUNT(*) FILTER (WHERE "status" = 'investigating'), 0),
    'resolved', COALESCE(COUNT(*) FILTER (WHERE "status" = 'resolved'), 0),
    'closed', COALESCE(COUNT(*) FILTER (WHERE "status" = 'closed'), 0)
  )
  FROM "public"."feedback_tickets";
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON TABLE "public"."feedback_rate_events" FROM PUBLIC;
  REVOKE ALL ON SEQUENCE "public"."feedback_rate_events_id_seq" FROM PUBLIC;
  REVOKE ALL ON TABLE "public"."feedback_tickets" FROM PUBLIC;
  REVOKE ALL ON SEQUENCE "public"."feedback_tickets_id_seq" FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."touch_feedback_updated_at"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."ingest_feedback_ticket"(uuid, jsonb, integer) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."admin_feedback_counts"() FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "public"."feedback_rate_events" FROM anon;
    REVOKE ALL ON SEQUENCE "public"."feedback_rate_events_id_seq" FROM anon;
    REVOKE ALL ON TABLE "public"."feedback_tickets" FROM anon;
    REVOKE ALL ON SEQUENCE "public"."feedback_tickets_id_seq" FROM anon;
    REVOKE ALL ON FUNCTION "public"."touch_feedback_updated_at"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."ingest_feedback_ticket"(uuid, jsonb, integer) FROM anon;
    REVOKE ALL ON FUNCTION "public"."admin_feedback_counts"() FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "public"."feedback_rate_events" FROM authenticated;
    REVOKE ALL ON SEQUENCE "public"."feedback_rate_events_id_seq" FROM authenticated;
    REVOKE ALL ON TABLE "public"."feedback_tickets" FROM authenticated;
    REVOKE ALL ON SEQUENCE "public"."feedback_tickets_id_seq" FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."touch_feedback_updated_at"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."ingest_feedback_ticket"(uuid, jsonb, integer) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."admin_feedback_counts"() FROM authenticated;
    GRANT SELECT ON TABLE "public"."feedback_tickets" TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."feedback_rate_events" TO service_role;
    GRANT USAGE, SELECT ON SEQUENCE "public"."feedback_rate_events_id_seq" TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."feedback_tickets" TO service_role;
    GRANT USAGE, SELECT ON SEQUENCE "public"."feedback_tickets_id_seq" TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."ingest_feedback_ticket"(uuid, jsonb, integer) TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."admin_feedback_counts"() TO service_role;
  END IF;

  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY "feedback_tickets_self_select" ON "public"."feedback_tickets" FOR SELECT TO authenticated USING (auth.uid() = "user_id")';

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION "public"."close_my_feedback_ticket"(p_id bigint)
      RETURNS text
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $body$
      DECLARE
        v_uid uuid := auth.uid();
        v_status text;
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
        END IF;

        SELECT "status" INTO v_status
        FROM "public"."feedback_tickets"
        WHERE "id" = p_id AND "user_id" = v_uid
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'not_found_or_forbidden' USING ERRCODE = '42501';
        END IF;

        IF v_status = 'closed' THEN
          RETURN 'closed';
        END IF;

        UPDATE "public"."feedback_tickets"
        SET "status" = 'closed'
        WHERE "id" = p_id AND "user_id" = v_uid;

        RETURN 'closed';
      END;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION "public"."delete_my_feedback_ticket"(p_id bigint)
      RETURNS boolean
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $body$
      DECLARE
        v_uid uuid := auth.uid();
      BEGIN
        IF v_uid IS NULL THEN
          RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
        END IF;

        DELETE FROM "public"."feedback_tickets"
        WHERE "id" = p_id AND "user_id" = v_uid;

        RETURN FOUND;
      END;
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION "public"."close_my_feedback_ticket"(bigint) FROM PUBLIC;
    REVOKE ALL ON FUNCTION "public"."delete_my_feedback_ticket"(bigint) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION "public"."close_my_feedback_ticket"(bigint) FROM anon;
      REVOKE ALL ON FUNCTION "public"."delete_my_feedback_ticket"(bigint) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      GRANT EXECUTE ON FUNCTION "public"."close_my_feedback_ticket"(bigint) TO authenticated;
      GRANT EXECUTE ON FUNCTION "public"."delete_my_feedback_ticket"(bigint) TO authenticated;
    END IF;
  END IF;
END $$;
