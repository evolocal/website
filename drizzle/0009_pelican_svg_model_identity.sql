CREATE OR REPLACE VIEW "public"."public_benchmark_svgs" AS
SELECT
  s."id" AS "submission_id",
  o."case_id",
  o."svg",
  s."artifact_id",
  s."engine",
  s."backend",
  s."suite",
  s."bundle_version",
  s."reasoning_mode",
  s."speed_metric",
  s."speed_tps",
  s."hardware_label",
  s."hardware_class",
  s."visibility",
  CASE WHEN s."visibility" = 'public' THEN p."github_login" ELSE NULL END AS "submitter_login",
  CASE WHEN s."visibility" = 'public' THEN p."avatar_url" ELSE NULL END AS "submitter_avatar_url",
  COALESCE(s."reviewed_at", s."created_at") AS "verified_at",
  NULLIF(btrim(s."payload"->>'model_title'), '') AS "model_title",
  NULLIF(btrim(s."payload"->>'model_quantization'), '') AS "model_quantization",
  NULLIF(btrim(s."payload"->>'model_publisher'), '') AS "model_publisher"
FROM "public"."benchmark_submissions" s
JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
CROSS JOIN LATERAL jsonb_to_recordset(
  CASE
    WHEN jsonb_typeof(s."payload"->'svg_outputs') = 'array' THEN s."payload"->'svg_outputs'
    ELSE '[]'::jsonb
  END
) AS o("case_id" text, "svg" text)
WHERE s."status" = 'approved'
  AND s."suite" = 'zh-svg-pelican'
  AND p."trust_level" <> 'blocked'
  AND o."case_id" IS NOT NULL
  AND o."svg" IS NOT NULL;
