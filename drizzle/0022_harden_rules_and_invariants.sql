ALTER TABLE "public"."tools" ADD COLUMN "seed_managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "public"."tools"
SET "seed_managed" = true
WHERE "slug" IN (
  'accurate-gguf-vram-calculator',
  'agent-zero',
  'alpaca',
  'anythingllm',
  'artificial-analysis',
  'big-agi',
  'candle',
  'chatbox',
  'cherry-studio',
  'cline',
  'comfyui',
  'cosyvoice',
  'deepseek',
  'diffusers',
  'dify',
  'draw-things',
  'executetorch',
  'exo',
  'faster-whisper',
  'fastgpt',
  'fastsd-cpu',
  'fish-speech',
  'funasr',
  'gemma',
  'glm',
  'goose',
  'gpt-oss',
  'gpt-sovits',
  'hugging-face',
  'index-tts',
  'inferyard',
  'invoke',
  'jan',
  'kilo-code',
  'koboldcpp',
  'krita-ai-diffusion',
  'librechat',
  'lightrag',
  'llama-cpp',
  'llama-swap',
  'llamafile',
  'lm-studio',
  'localai',
  'maxkb',
  'minicpm',
  'mistral',
  'mlc-llm',
  'mlx',
  'msty',
  'mteb',
  'muse',
  'nemotron',
  'ollama',
  'onnx-runtime',
  'onyx',
  'open-interpreter',
  'open-webui',
  'opencode',
  'openhands',
  'page-assist',
  'phi',
  'piper',
  'privategpt',
  'qwen',
  'ragflow',
  'reins',
  'rvc',
  'sd-webui-forge',
  'self-llm',
  'sglang',
  'sherpa-onnx',
  'sillytavern',
  'smol-course',
  'smollm',
  'stability-matrix',
  'stable-diffusion-cpp',
  'surfsense',
  'swarmui',
  'tabbyapi',
  'tensorrt-llm',
  'transformers-js',
  'txtai',
  'vllm',
  'wangp',
  'whisper',
  'whisper-cpp',
  'willitrun-ai',
  'zoo-code'
);--> statement-breakpoint
UPDATE "public"."user_profiles"
SET "display_name" = left("display_name", 80)
WHERE char_length("display_name") > 80;--> statement-breakpoint
ALTER TABLE "public"."user_profiles" ADD CONSTRAINT "user_profiles_display_name_len_check" CHECK (char_length("user_profiles"."display_name") <= 80);--> statement-breakpoint
CREATE TABLE "benchmark_submission_rate_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "benchmark_submission_rate_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "benchmark_submission_rate_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "benchmark_submission_rate_events" ADD CONSTRAINT "benchmark_submission_rate_events_user_id_user_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "benchmark_submission_rate_events_user_created_idx" ON "benchmark_submission_rate_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE TABLE "withdrawn_submission_tombstones" (
	"user_id" uuid NOT NULL,
	"source_manifest_sha256" text NOT NULL,
	"artifact_id" text NOT NULL,
	"withdrawn_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "withdrawn_submission_tombstones_pkey" PRIMARY KEY("user_id","source_manifest_sha256","artifact_id")
);
--> statement-breakpoint
ALTER TABLE "withdrawn_submission_tombstones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "withdrawn_submission_tombstones" ADD CONSTRAINT "withdrawn_submission_tombstones_user_id_user_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "public"."benchmark_submission_rate_events" ("user_id", "created_at")
SELECT "user_id", "created_at"
FROM "public"."benchmark_submissions"
WHERE "created_at" >= now() - interval '2 hours';--> statement-breakpoint
INSERT INTO "public"."withdrawn_submission_tombstones" ("user_id", "source_manifest_sha256", "artifact_id", "withdrawn_at")
SELECT "user_id", "source_manifest_sha256", "artifact_id", COALESCE("updated_at", "created_at")
FROM "public"."benchmark_submissions"
WHERE "status" = 'withdrawn'
ON CONFLICT ("user_id", "source_manifest_sha256", "artifact_id") DO NOTHING;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."ingest_benchmark_submission"(
  p_user_id uuid,
  p_payload jsonb,
  p_hourly_limit integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_trust text;
  v_existing record;
  v_recent integer;
  v_status text;
  v_inserted record;
  v_manifest_sha text := p_payload->>'source_manifest_sha256';
  v_artifact_id text := p_payload->>'artifact_id';
  v_binding text := COALESCE(NULLIF(p_payload->>'binding_confidence', ''), 'catalog_matched');
BEGIN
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

  SELECT "id", "status", "visibility" INTO v_existing
  FROM "public"."benchmark_submissions"
  WHERE "user_id" = p_user_id
    AND "source_manifest_sha256" = v_manifest_sha
    AND "artifact_id" = v_artifact_id;

  IF FOUND THEN
    IF v_existing."status" = 'withdrawn' THEN
      INSERT INTO "public"."withdrawn_submission_tombstones" (
        "user_id",
        "source_manifest_sha256",
        "artifact_id"
      ) VALUES (
        p_user_id,
        v_manifest_sha,
        v_artifact_id
      )
      ON CONFLICT ("user_id", "source_manifest_sha256", "artifact_id") DO NOTHING;

      RETURN jsonb_build_object(
        'outcome', 'error',
        'error', 'already_withdrawn',
        'submission_id', v_existing."id",
        'http_status', 409
      );
    END IF;
    RETURN jsonb_build_object(
      'outcome', 'duplicate',
      'submission_id', v_existing."id",
      'status', v_existing."status",
      'visibility', v_existing."visibility",
      'http_status', 200
    );
  END IF;

  PERFORM 1
  FROM "public"."withdrawn_submission_tombstones"
  WHERE "user_id" = p_user_id
    AND "source_manifest_sha256" = v_manifest_sha
    AND "artifact_id" = v_artifact_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'outcome', 'error',
      'error', 'already_withdrawn',
      'http_status', 409
    );
  END IF;

  DELETE FROM "public"."benchmark_submission_rate_events"
  WHERE "user_id" = p_user_id
    AND "created_at" < now() - interval '1 hour';

  SELECT count(*)::int INTO v_recent
  FROM "public"."benchmark_submission_rate_events"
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

  v_status := CASE
    WHEN v_trust = 'trusted' AND v_binding = 'catalog_matched' THEN 'approved'
    ELSE 'pending'
  END;

  INSERT INTO "public"."benchmark_submissions" (
    "user_id",
    "schema_version",
    "artifact_id",
    "model_source_ref",
    "binding_confidence",
    "engine",
    "backend",
    "suite",
    "bundle_version",
    "scorer_version",
    "reasoning_mode",
    "speed_metric",
    "speed_tps",
    "passed",
    "total",
    "pass_rate",
    "peak_mem_bytes",
    "hardware_label",
    "hardware_class",
    "source_manifest_sha256",
    "payload",
    "visibility",
    "note",
    "status",
    "reviewed_at"
  ) VALUES (
    p_user_id,
    p_payload->>'schema_version',
    v_artifact_id,
    COALESCE(p_payload->>'model_source_ref', ''),
    v_binding,
    p_payload->>'engine',
    p_payload->>'backend',
    p_payload->>'suite',
    p_payload->>'bundle_version',
    p_payload->>'scorer_version',
    p_payload->>'reasoning_mode',
    p_payload->>'speed_metric',
    NULLIF(p_payload->>'speed_tps', '')::double precision,
    NULLIF(p_payload->>'passed', '')::integer,
    NULLIF(p_payload->>'total', '')::integer,
    NULLIF(p_payload->>'pass_rate', '')::double precision,
    NULLIF(p_payload->>'peak_mem_bytes', '')::bigint,
    p_payload->>'hardware_label',
    p_payload->>'hardware_class',
    v_manifest_sha,
    p_payload,
    COALESCE(NULLIF(p_payload->>'visibility', ''), 'public'),
    COALESCE(p_payload->>'note', ''),
    v_status,
    CASE WHEN v_status = 'approved' THEN now() ELSE NULL END
  )
  RETURNING "id", "status", "visibility" INTO v_inserted;

  INSERT INTO "public"."benchmark_submission_rate_events" ("user_id")
  VALUES (p_user_id);

  RETURN jsonb_build_object(
    'outcome', 'created',
    'submission_id', v_inserted."id",
    'status', v_inserted."status",
    'visibility', v_inserted."visibility",
    'http_status', 201
  );
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fill_submission_report_metrics"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_payload_changed boolean := (TG_OP = 'UPDATE' AND NEW."payload" IS DISTINCT FROM OLD."payload");
BEGIN
  IF TG_OP = 'INSERT' THEN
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
    IF NEW."agent_metrics" = '{}'::jsonb THEN
      NEW."agent_metrics" := NULL;
    END IF;
    IF NEW."agent_metrics" IS NULL
      AND jsonb_typeof(NEW."payload"->'agent_metrics') = 'object'
      AND NEW."payload"->'agent_metrics' <> '{}'::jsonb
    THEN
      NEW."agent_metrics" := NEW."payload"->'agent_metrics';
    END IF;
    NEW."agent_id" := COALESCE(
      NULLIF(btrim(NEW."agent_id"), ''),
      NULLIF(btrim(NEW."payload"->>'agent_id'), ''),
      NULLIF(btrim(NEW."agent_metrics"->>'agent_id'), '')
    );
  ELSE
    IF v_payload_changed THEN
      IF NEW."peak_gpu_mem_bytes" IS NOT DISTINCT FROM OLD."peak_gpu_mem_bytes" THEN
        NEW."peak_gpu_mem_bytes" := NULLIF(NEW."payload"->>'peak_gpu_mem_bytes', '')::bigint;
      END IF;
      IF NEW."decode_tps" IS NOT DISTINCT FROM OLD."decode_tps" THEN
        NEW."decode_tps" := NULLIF(NEW."payload"->>'decode_tps', '')::double precision;
      END IF;
      IF NEW."output_tps" IS NOT DISTINCT FROM OLD."output_tps" THEN
        NEW."output_tps" := NULLIF(NEW."payload"->>'output_tps', '')::double precision;
      END IF;
      IF NEW."latency_p50_ms" IS NOT DISTINCT FROM OLD."latency_p50_ms" THEN
        NEW."latency_p50_ms" := NULLIF(NEW."payload"->>'latency_p50_ms', '')::double precision;
      END IF;
      IF NEW."latency_p95_ms" IS NOT DISTINCT FROM OLD."latency_p95_ms" THEN
        NEW."latency_p95_ms" := NULLIF(NEW."payload"->>'latency_p95_ms', '')::double precision;
      END IF;
      IF NEW."context_size" IS NOT DISTINCT FROM OLD."context_size" THEN
        NEW."context_size" := NULLIF(NEW."payload"->>'context_size', '')::integer;
      END IF;
      IF NEW."category_scores" IS NOT DISTINCT FROM OLD."category_scores" THEN
        NEW."category_scores" := CASE
          WHEN jsonb_typeof(NEW."payload"->'category_scores') = 'object'
            AND NEW."payload"->'category_scores' <> '{}'::jsonb
          THEN NEW."payload"->'category_scores'
          ELSE NULL
        END;
      END IF;
      IF NEW."launch_config" IS NOT DISTINCT FROM OLD."launch_config" THEN
        NEW."launch_config" := CASE
          WHEN jsonb_typeof(NEW."payload"->'launch_config') = 'object'
            AND NEW."payload"->'launch_config' <> '{}'::jsonb
          THEN NEW."payload"->'launch_config'
          ELSE NULL
        END;
      END IF;
      IF NEW."agent_metrics" IS NOT DISTINCT FROM OLD."agent_metrics" THEN
        NEW."agent_metrics" := CASE
          WHEN jsonb_typeof(NEW."payload"->'agent_metrics') = 'object'
            AND NEW."payload"->'agent_metrics' <> '{}'::jsonb
          THEN NEW."payload"->'agent_metrics'
          ELSE NULL
        END;
      END IF;
      IF NEW."agent_id" IS NOT DISTINCT FROM OLD."agent_id" THEN
        NEW."agent_id" := COALESCE(
          NULLIF(btrim(NEW."payload"->>'agent_id'), ''),
          NULLIF(btrim(NEW."agent_metrics"->>'agent_id'), '')
        );
      END IF;
    END IF;
    IF NEW."category_scores" = '{}'::jsonb THEN
      NEW."category_scores" := NULL;
    END IF;
    IF NEW."launch_config" = '{}'::jsonb THEN
      NEW."launch_config" := NULL;
    END IF;
    IF NEW."agent_metrics" = '{}'::jsonb THEN
      NEW."agent_metrics" := NULL;
    END IF;
    IF NEW."agent_id" IS NULL AND NEW."agent_metrics" IS DISTINCT FROM OLD."agent_metrics" THEN
      NEW."agent_id" := NULLIF(btrim(NEW."agent_metrics"->>'agent_id'), '');
    END IF;
  END IF;

  IF NEW."speed_metric" = 'decode_tps' THEN
    NEW."decode_tps" := COALESCE(NEW."decode_tps", NEW."speed_tps");
  ELSIF NEW."speed_metric" = 'output_tps' THEN
    NEW."output_tps" := COALESCE(NEW."output_tps", NEW."speed_tps");
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "benchmark_submissions_fill_report_metrics" ON "public"."benchmark_submissions";--> statement-breakpoint
CREATE TRIGGER "benchmark_submissions_fill_report_metrics"
BEFORE INSERT OR UPDATE ON "public"."benchmark_submissions"
FOR EACH ROW EXECUTE FUNCTION "public"."fill_submission_report_metrics"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."refresh_community_aggregate_bucket"(
  p_artifact_id text,
  p_hardware_class text,
  p_engine text,
  p_backend text,
  p_suite text,
  p_bundle_version text,
  p_scorer_version text,
  p_reasoning_mode text,
  p_speed_metric text,
  p_agent_id text DEFAULT '',
  p_context_tier integer DEFAULT 0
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
    OR p_agent_id IS NULL
    OR p_context_tier IS NULL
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
      p_speed_metric,
      p_agent_id,
      p_context_tier
    )
  );

  WITH eligible AS (
    SELECT s.*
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
      AND ((p_agent_id = '' AND s."agent_id" IS NULL) OR s."agent_id" = p_agent_id)
      AND (
        (p_suite <> 'agent-interaction' AND p_context_tier = 0)
        OR (
          p_suite = 'agent-interaction'
          AND "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size") = p_context_tier
        )
      )
  ),
  cat_agg AS (
    SELECT NULLIF(jsonb_object_agg(c.cat_key, to_jsonb(c.median_pass_rate)), '{}'::jsonb) AS rates
    FROM (
      SELECT
        kv.key AS cat_key,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (kv.value->>'pass_rate')::double precision) AS median_pass_rate
      FROM eligible e
      CROSS JOIN LATERAL jsonb_each(
        CASE WHEN jsonb_typeof(e."category_scores") = 'object'
          THEN e."category_scores"
          ELSE '{}'::jsonb
        END
      ) AS kv(key, value)
      WHERE jsonb_typeof(kv.value) = 'object'
        AND jsonb_typeof(kv.value->'pass_rate') = 'number'
      GROUP BY kv.key
    ) c
  ),
  rep_launch AS (
    SELECT e."launch_config"
    FROM eligible e
    WHERE e."launch_config" IS NOT NULL
    ORDER BY
      e."pass_rate" DESC NULLS LAST,
      e."speed_tps" DESC NULLS LAST,
      COALESCE(e."reviewed_at", e."created_at") DESC,
      e."id" DESC
    LIMIT 1
  ),
  rep_agent AS (
    SELECT e."agent_metrics"
    FROM eligible e
    WHERE e."agent_metrics" IS NOT NULL
    ORDER BY
      e."pass_rate" DESC NULLS LAST,
      e."speed_tps" DESC NULLS LAST,
      COALESCE(e."reviewed_at", e."created_at") DESC,
      e."id" DESC
    LIMIT 1
  ),
  curve_agg AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'bucket', c.bucket,
          'min_tokens', c.min_tokens,
          'max_tokens', c.max_tokens,
          'turns', c.turns,
          'decode_tps_median', c.decode_tps_median,
          'warm_ttft_median_ms', c.warm_ttft_median_ms
        )
        ORDER BY c.min_tokens ASC, c.max_tokens ASC, c.bucket ASC
      ),
      '[]'::jsonb
    ) AS curve
    FROM (
      SELECT
        pt->>'bucket' AS bucket,
        min((pt->>'min_tokens')::int) AS min_tokens,
        max((pt->>'max_tokens')::int) AS max_tokens,
        GREATEST(1, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY (pt->>'turns')::double precision))::int) AS turns,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (pt->>'decode_tps_median')::double precision)
          FILTER (WHERE jsonb_typeof(pt->'decode_tps_median') = 'number') AS decode_tps_median,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (pt->>'warm_ttft_median_ms')::double precision)
          FILTER (WHERE jsonb_typeof(pt->'warm_ttft_median_ms') = 'number') AS warm_ttft_median_ms
      FROM eligible e
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(e."agent_metrics"->'decode_curve') = 'array'
          THEN e."agent_metrics"->'decode_curve'
          ELSE '[]'::jsonb
        END
      ) AS pt
      WHERE e."agent_metrics" IS NOT NULL
        AND jsonb_typeof(pt) = 'object'
        AND NULLIF(btrim(pt->>'bucket'), '') IS NOT NULL
      GROUP BY pt->>'bucket'
      ORDER BY
        count(*) DESC,
        min((pt->>'min_tokens')::int) ASC,
        max((pt->>'max_tokens')::int) ASC,
        pt->>'bucket' ASC
      LIMIT 12
    ) c
  ),
  agent_agg AS (
    SELECT
      CASE WHEN count(*) FILTER (WHERE e."agent_metrics" IS NOT NULL) = 0 THEN NULL
      ELSE (
        SELECT jsonb_build_object(
          'agent_id', ra."agent_metrics"->>'agent_id',
          'agent_version', ra."agent_metrics"->>'agent_version',
          'protocol_mode', ra."agent_metrics"->>'protocol_mode',
          'scenario_id', ra."agent_metrics"->>'scenario_id',
          'context_tier', COALESCE(
            NULLIF(p_context_tier, 0),
            CASE
              WHEN jsonb_typeof(ra."agent_metrics"->'context_tier') = 'number'
                AND (ra."agent_metrics"->>'context_tier') ~ '^[0-9]+$'
              THEN (ra."agent_metrics"->>'context_tier')::int
              ELSE NULL
            END
          ),
          'actual_context_min_tokens', agg.ctx_min,
          'actual_context_median_tokens', CASE
            WHEN agg.ctx_med IS NULL THEN NULL
            WHEN agg.ctx_min IS NOT NULL AND agg.ctx_max IS NOT NULL THEN LEAST(GREATEST(agg.ctx_med, agg.ctx_min), GREATEST(agg.ctx_max, agg.ctx_min))
            WHEN agg.ctx_min IS NOT NULL THEN GREATEST(agg.ctx_med, agg.ctx_min)
            WHEN agg.ctx_max IS NOT NULL THEN LEAST(agg.ctx_med, agg.ctx_max)
            ELSE agg.ctx_med
          END,
          'actual_context_max_tokens', CASE
            WHEN agg.ctx_min IS NOT NULL AND agg.ctx_max IS NOT NULL THEN GREATEST(agg.ctx_max, agg.ctx_min)
            ELSE agg.ctx_max
          END,
          'sweet_spot_reached', agg.sweet_spot_reached,
          'cold_prefill_tps', agg.cold_prefill_tps,
          'cold_ttft_s', agg.cold_ttft_s,
          'prefill_source', CASE
            WHEN jsonb_typeof(ra."agent_metrics"->'prefill_source') = 'string'
            THEN ra."agent_metrics"->>'prefill_source'
            ELSE NULL
          END,
          'warm_ttft_p50_ms', agg.warm_ttft_p50_ms,
          'warm_ttft_p95_ms', CASE
            WHEN agg.warm_ttft_p50_ms IS NOT NULL AND agg.warm_ttft_p95_ms IS NOT NULL
            THEN GREATEST(agg.warm_ttft_p95_ms, agg.warm_ttft_p50_ms)
            ELSE agg.warm_ttft_p95_ms
          END,
          'incremental_prefill_tps', agg.incremental_prefill_tps,
          'cache_hit_rate', agg.cache_hit_rate,
          'agent_prefix_stability', agg.agent_prefix_stability,
          'decode_tps_median', agg.decode_tps_median,
          'decode_curve', (SELECT curve FROM curve_agg),
          'primary_turns', COALESCE(agg.primary_turns, (ra."agent_metrics"->>'primary_turns')::int, 0),
          'total_tool_calls', COALESCE(agg.total_tool_calls, (ra."agent_metrics"->>'total_tool_calls')::int, 0),
          'valid_tool_call_rate', CASE
            WHEN COALESCE(agg.total_tool_calls, (ra."agent_metrics"->>'total_tool_calls')::int, 0) = 0 THEN NULL
            ELSE agg.valid_tool_call_rate
          END,
          'protocol_errors', COALESCE(agg.protocol_errors, (ra."agent_metrics"->>'protocol_errors')::int, 0),
          'compaction_count', COALESCE(agg.compaction_count, (ra."agent_metrics"->>'compaction_count')::int, 0),
          'completion_status', ra."agent_metrics"->>'completion_status',
          'wall_time_s', CASE
            WHEN agg.wall_time_s IS NOT NULL AND agg.model_time_s IS NOT NULL
            THEN GREATEST(agg.wall_time_s, agg.model_time_s)
            ELSE agg.wall_time_s
          END,
          'model_time_s', agg.model_time_s,
          'agent_overhead_s', agg.agent_overhead_s
        )
        FROM rep_agent ra
        CROSS JOIN (
          SELECT
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'actual_context_min_tokens'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'actual_context_min_tokens') = 'number'))::int AS ctx_min,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'actual_context_median_tokens'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'actual_context_median_tokens') = 'number'))::int AS ctx_med,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'actual_context_max_tokens'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'actual_context_max_tokens') = 'number'))::int AS ctx_max,
            (count(*) FILTER (WHERE (e2."agent_metrics"->>'sweet_spot_reached')::boolean) * 2
              >= count(*) FILTER (WHERE e2."agent_metrics" IS NOT NULL)) AS sweet_spot_reached,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'cold_prefill_tps'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'cold_prefill_tps') = 'number') AS cold_prefill_tps,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'cold_ttft_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'cold_ttft_s') = 'number') AS cold_ttft_s,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'warm_ttft_p50_ms'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'warm_ttft_p50_ms') = 'number') AS warm_ttft_p50_ms,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'warm_ttft_p95_ms'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'warm_ttft_p95_ms') = 'number') AS warm_ttft_p95_ms,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'incremental_prefill_tps'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'incremental_prefill_tps') = 'number') AS incremental_prefill_tps,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'cache_hit_rate'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'cache_hit_rate') = 'number') AS cache_hit_rate,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'agent_prefix_stability'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'agent_prefix_stability') = 'number') AS agent_prefix_stability,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'decode_tps_median'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'decode_tps_median') = 'number') AS decode_tps_median,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'primary_turns'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'primary_turns') = 'number'))::int AS primary_turns,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'total_tool_calls'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'total_tool_calls') = 'number'))::int AS total_tool_calls,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'valid_tool_call_rate'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'valid_tool_call_rate') = 'number') AS valid_tool_call_rate,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'protocol_errors'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'protocol_errors') = 'number'))::int AS protocol_errors,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'compaction_count'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'compaction_count') = 'number'))::int AS compaction_count,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'wall_time_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'wall_time_s') = 'number') AS wall_time_s,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'model_time_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'model_time_s') = 'number') AS model_time_s,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY "public"."extract_agent_metric_num"(e2."agent_metrics", 'agent_overhead_s'))
              FILTER (WHERE jsonb_typeof(e2."agent_metrics"->'agent_overhead_s') = 'number') AS agent_overhead_s
          FROM eligible e2
          WHERE e2."agent_metrics" IS NOT NULL
        ) agg
      )
      END AS metrics
    FROM eligible e
  )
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
    "agent_id",
    "context_tier",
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
    "median_agent_metrics"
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
    COALESCE(s."agent_id", '') AS "agent_id",
    "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size") AS "context_tier",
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
    (SELECT rates FROM cat_agg) AS "median_category_pass_rates",
    (SELECT "launch_config" FROM rep_launch) AS "recommended_launch_config",
    (SELECT "metrics" FROM agent_agg) AS "median_agent_metrics"
  FROM eligible s
  GROUP BY
    s."artifact_id",
    s."hardware_class",
    s."engine",
    s."backend",
    s."suite",
    s."bundle_version",
    s."scorer_version",
    s."reasoning_mode",
    s."speed_metric",
    COALESCE(s."agent_id", ''),
    "public"."community_aggregate_context_tier"(s."suite", s."agent_metrics", s."context_size")
  ON CONFLICT (
    "artifact_id",
    "hardware_class",
    "engine",
    "backend",
    "suite",
    "bundle_version",
    "scorer_version",
    "reasoning_mode",
    "speed_metric",
    "agent_id",
    "context_tier"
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
    "recommended_launch_config" = EXCLUDED."recommended_launch_config",
    "median_agent_metrics" = EXCLUDED."median_agent_metrics";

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
      AND "speed_metric" = p_speed_metric
      AND "agent_id" = p_agent_id
      AND "context_tier" = p_context_tier;
  END IF;
END;
$$;--> statement-breakpoint
DO $$
BEGIN
  REVOKE ALL ON TABLE "public"."benchmark_submission_rate_events" FROM PUBLIC;
  REVOKE ALL ON SEQUENCE "public"."benchmark_submission_rate_events_id_seq" FROM PUBLIC;
  REVOKE ALL ON TABLE "public"."withdrawn_submission_tombstones" FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."ingest_benchmark_submission"(uuid, jsonb, integer) FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."fill_submission_report_metrics"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer) FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "public"."benchmark_submission_rate_events" FROM anon;
    REVOKE ALL ON SEQUENCE "public"."benchmark_submission_rate_events_id_seq" FROM anon;
    REVOKE ALL ON TABLE "public"."withdrawn_submission_tombstones" FROM anon;
    REVOKE ALL ON FUNCTION "public"."ingest_benchmark_submission"(uuid, jsonb, integer) FROM anon;
    REVOKE ALL ON FUNCTION "public"."fill_submission_report_metrics"() FROM anon;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "public"."benchmark_submission_rate_events" FROM authenticated;
    REVOKE ALL ON SEQUENCE "public"."benchmark_submission_rate_events_id_seq" FROM authenticated;
    REVOKE ALL ON TABLE "public"."withdrawn_submission_tombstones" FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."ingest_benchmark_submission"(uuid, jsonb, integer) FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."fill_submission_report_metrics"() FROM authenticated;
    REVOKE ALL ON FUNCTION "public"."refresh_community_aggregate_bucket"(text, text, text, text, text, text, text, text, text, text, integer) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."benchmark_submission_rate_events" TO service_role;
    GRANT USAGE, SELECT ON SEQUENCE "public"."benchmark_submission_rate_events_id_seq" TO service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."withdrawn_submission_tombstones" TO service_role;
    GRANT EXECUTE ON FUNCTION "public"."ingest_benchmark_submission"(uuid, jsonb, integer) TO service_role;
  END IF;

  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION "public"."withdraw_submission"(p_id bigint)
      RETURNS text
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_catalog
      AS $body$
      DECLARE
        v_row record;
      BEGIN
        SELECT "status", "user_id", "source_manifest_sha256", "artifact_id" INTO v_row
        FROM "public"."benchmark_submissions"
        WHERE "id" = p_id AND "user_id" = auth.uid()
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'not_found_or_forbidden' USING ERRCODE = '42501';
        END IF;

        IF v_row."status" = 'withdrawn' THEN
          INSERT INTO "public"."withdrawn_submission_tombstones" (
            "user_id",
            "source_manifest_sha256",
            "artifact_id"
          ) VALUES (
            v_row."user_id",
            v_row."source_manifest_sha256",
            v_row."artifact_id"
          )
          ON CONFLICT ("user_id", "source_manifest_sha256", "artifact_id") DO NOTHING;
          RETURN 'withdrawn';
        END IF;

        IF v_row."status" NOT IN ('pending', 'approved') THEN
          RAISE EXCEPTION 'invalid_transition' USING ERRCODE = '22023';
        END IF;

        INSERT INTO "public"."withdrawn_submission_tombstones" (
          "user_id",
          "source_manifest_sha256",
          "artifact_id"
        ) VALUES (
          v_row."user_id",
          v_row."source_manifest_sha256",
          v_row."artifact_id"
        )
        ON CONFLICT ("user_id", "source_manifest_sha256", "artifact_id") DO NOTHING;

        UPDATE "public"."benchmark_submissions"
        SET "status" = 'withdrawn'
        WHERE "id" = p_id AND "user_id" = auth.uid();

        RETURN 'withdrawn';
      END;
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION "public"."withdraw_submission"(bigint) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION "public"."withdraw_submission"(bigint) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      GRANT EXECUTE ON FUNCTION "public"."withdraw_submission"(bigint) TO authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE $fn$
        CREATE OR REPLACE FUNCTION "public"."delete_withdrawn_submission"(p_id bigint)
        RETURNS boolean
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public, pg_catalog
        AS $body$
        DECLARE
          v_row record;
        BEGIN
          SELECT "user_id", "source_manifest_sha256", "artifact_id" INTO v_row
          FROM "public"."benchmark_submissions"
          WHERE "id" = p_id AND "user_id" = auth.uid() AND "status" = 'withdrawn'
          FOR UPDATE;

          IF NOT FOUND THEN
            RETURN false;
          END IF;

          INSERT INTO "public"."withdrawn_submission_tombstones" (
            "user_id",
            "source_manifest_sha256",
            "artifact_id"
          ) VALUES (
            v_row."user_id",
            v_row."source_manifest_sha256",
            v_row."artifact_id"
          )
          ON CONFLICT ("user_id", "source_manifest_sha256", "artifact_id") DO NOTHING;

          DELETE FROM "public"."benchmark_submissions"
          WHERE "id" = p_id AND "user_id" = auth.uid() AND "status" = 'withdrawn';

          RETURN FOUND;
        END;
        $body$;
      $fn$;

      REVOKE ALL ON FUNCTION "public"."delete_withdrawn_submission"(bigint) FROM PUBLIC;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION "public"."delete_withdrawn_submission"(bigint) FROM anon;
      END IF;
      GRANT EXECUTE ON FUNCTION "public"."delete_withdrawn_submission"(bigint) TO authenticated;
    END IF;
  END IF;

  IF to_regclass('auth.identities') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION "public"."sync_profile_from_github_identity"(p_user_id uuid)
      RETURNS "public"."user_profiles"
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, auth, pg_catalog
      AS $body$
      DECLARE
        v_provider_id text;
        v_id_data jsonb;
        v_login text;
        v_name text;
        v_avatar text;
        v_row "public"."user_profiles";
      BEGIN
        SELECT
          COALESCE(NULLIF(i.provider_id, ''), NULLIF(i.identity_data->>'provider_id', ''), NULLIF(i.identity_data->>'sub', '')),
          COALESCE(i.identity_data, '{}'::jsonb)
        INTO v_provider_id, v_id_data
        FROM "auth"."identities" i
        WHERE i.user_id = p_user_id AND i.provider = 'github'
        ORDER BY i.created_at ASC
        LIMIT 1;

        IF NOT FOUND OR v_provider_id IS NULL THEN
          RAISE EXCEPTION 'github_identity_required' USING ERRCODE = '42501';
        END IF;

        v_login := COALESCE(
          NULLIF(v_id_data->>'user_name', ''),
          NULLIF(v_id_data->>'preferred_username', '')
        );
        IF v_login IS NULL THEN
          RAISE EXCEPTION 'github_login_missing' USING ERRCODE = '42501';
        END IF;

        v_name := left(COALESCE(NULLIF(v_id_data->>'full_name', ''), NULLIF(v_id_data->>'name', ''), v_login), 80);
        v_avatar := COALESCE(v_id_data->>'avatar_url', '');

        INSERT INTO "public"."user_profiles" ("user_id", "github_id", "github_login", "display_name", "avatar_url")
        VALUES (p_user_id, v_provider_id, v_login, v_name, v_avatar)
        ON CONFLICT ("user_id") DO UPDATE SET
          "github_id" = EXCLUDED."github_id",
          "github_login" = EXCLUDED."github_login",
          "avatar_url" = CASE WHEN EXCLUDED."avatar_url" <> '' THEN EXCLUDED."avatar_url" ELSE "public"."user_profiles"."avatar_url" END,
          "display_name" = CASE WHEN "public"."user_profiles"."display_name" = '' THEN EXCLUDED."display_name" ELSE "public"."user_profiles"."display_name" END
        RETURNING * INTO v_row;

        RETURN v_row;
      END;
      $body$;
    $fn$;

    REVOKE ALL ON FUNCTION "public"."sync_profile_from_github_identity"(uuid) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      REVOKE ALL ON FUNCTION "public"."sync_profile_from_github_identity"(uuid) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      REVOKE ALL ON FUNCTION "public"."sync_profile_from_github_identity"(uuid) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT EXECUTE ON FUNCTION "public"."sync_profile_from_github_identity"(uuid) TO service_role;
    END IF;
  END IF;
END $$;--> statement-breakpoint
SELECT "public"."refresh_community_aggregates"();
