import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";

import { runMigrations } from "../../src/db/migrate";
import { communitySubmissionInputSchema } from "../../src/modules/community/contracts";
import {
  buildInferYardDeepLink,
  type InferYardDeepLinkInput,
} from "../../src/modules/community/launch-config";
import {
  parseCommunitySubmission,
  type ValidSubmission,
} from "../../supabase/functions/inferyard-submit/validate";

const execFileAsync = promisify(execFile);
const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

export interface DeepLinkRoundtripCase {
  url: string;
  expected: {
    artifact_id: string;
    title: string;
    engine: string;
    context_size: number;
    gpu_layers: number | null;
    threads: number | null;
    formal: boolean;
    memory_override: boolean;
    extra_args: string[];
    env: Record<string, string>;
    request_params: Record<string, string | number | boolean>;
    tuning: { source: string; answer_class?: string; mode?: string } | null;
  };
}

export interface CrossRepoRoundtripResult {
  emittedCount: number;
  suites: string[];
  aggregateCount: number;
  deepLinkCount: number;
}

function isEnoentError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "ENOENT";
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = value;
  }
  return out;
}

function parseAggregateRows(rawText: string): Array<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    throw new Error("expected aggregate JSON array from public_community_aggregates");
  }
  const rows: Array<Record<string, unknown>> = [];
  for (const item of parsed) {
    const rec = asRecord(item);
    if (!rec) {
      throw new Error("expected object element inside public_community_aggregates JSON array");
    }
    rows.push(rec);
  }
  return rows;
}

export async function runGoCommand(
  inferyardDir: string,
  args: string[],
  extraEnv?: Record<string, string>,
): Promise<string> {
  const env = { ...process.env, CGO_ENABLED: "0", ...extraEnv };
  const opts = { cwd: inferyardDir, env, maxBuffer: 16 * 1024 * 1024 };
  try {
    return (await execFileAsync("go", args, opts)).stdout;
  } catch (err) {
    if (!isEnoentError(err)) throw err;
    return (await execFileAsync("mise", ["exec", "--", "go", ...args], opts)).stdout;
  }
}

function allocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("failed to allocate loopback port")));
        return;
      }
      server.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
  });
}

function makeDeepLinkCase(input: InferYardDeepLinkInput): DeepLinkRoundtripCase {
  const url = buildInferYardDeepLink(input);
  if (!url) throw new Error(`buildInferYardDeepLink returned null for ${input.engine ?? input.artifactId}`);
  const cfg = input.launchConfig;
  const memoryOverride = Boolean(cfg?.memory_override);
  if (memoryOverride && new URL(url).searchParams.get("memory_override") !== "1") {
    throw new Error(`deep link for ${input.artifactId} missing memory_override=1: ${url}`);
  }
  return {
    url,
    expected: {
      artifact_id: input.artifactId,
      title: input.modelTitle ?? "",
      engine: (input.engine ?? "").toLowerCase(),
      context_size: cfg?.context_size ?? input.contextSize ?? 0,
      gpu_layers: cfg?.gpu_layers ?? null,
      threads: cfg?.threads ?? null,
      formal: Boolean(cfg?.formal),
      memory_override: memoryOverride,
      extra_args: cfg?.startup_args ?? [],
      env: cfg?.env ?? {},
      request_params: cfg?.request_params ?? {},
      tuning: cfg?.tuning
        ? {
            source: cfg.tuning.source,
            ...(cfg.tuning.answer_class ? { answer_class: cfg.tuning.answer_class } : {}),
            ...(cfg.tuning.mode ? { mode: cfg.tuning.mode } : {}),
          }
        : null,
    },
  };
}

export function buildDeepLinkRoundtripCases(): DeepLinkRoundtripCase[] {
  return [
    makeDeepLinkCase({
      artifactId: "contract-qwen3-8b-q4", modelTitle: "Qwen3 8B Q4", engine: "llama-cpp",
      launchConfig: {
        context_size: 16384, gpu_layers: 99, threads: 8, formal: true,
        startup_args: ["-fa", "on", "--cache-type-k", "q8_0"],
        env: { GGML_METAL_FUSION: "1" },
        request_params: { temperature: 0.2, top_k: 40, fast_path: true },
        tuning: { source: "llama_cpp_auto", answer_class: "exact", mode: "quick" },
      },
    }),
    makeDeepLinkCase({
      artifactId: "contract-qwen3-14b-mlx", modelTitle: "Qwen3 14B MLX", engine: "mlx-lm",
      launchConfig: {
        context_size: 32768, formal: true,
        startup_args: ["--prompt-cache-size", "4", "--kv-bits", "8"],
        env: { MLX_METAL_FAST_SYNCH: "1" },
        tuning: { source: "mlx_lm_auto", answer_class: "quality", mode: "thorough" },
      },
    }),
    makeDeepLinkCase({
      artifactId: "contract-qwen3-32b-awq", modelTitle: "Qwen3 32B AWQ", engine: "vllm",
      launchConfig: {
        context_size: 32768,
        startup_args: ["--gpu-memory-utilization", "0.92", "--kv-cache-dtype", "fp8"],
        env: { VLLM_USE_V1: "1" }, request_params: { top_p: 0.95 },
        tuning: { source: "vllm_auto", answer_class: "placement", mode: "thorough" },
      },
    }),
    makeDeepLinkCase({
      artifactId: "contract-qwen3-ops-8b-q4", modelTitle: "Qwen3 Ops 8B", engine: "strata",
      launchConfig: {
        context_size: 32768, formal: true,
        startup_args: ["--kv-grow", "--kv", "q8_0"],
        env: { STRATA_CUDA_GRAPHS: "1" }, request_params: { draft_len: 4, fast_path: true },
        tuning: { source: "strata_auto", answer_class: "placement", mode: "thorough" },
      },
    }),
    makeDeepLinkCase({
      artifactId: "contract-qwen4-splash", modelTitle: "Qwen4 Splash", engine: "splash",
      launchConfig: {
        context_size: 32768, formal: true,
        startup_args: ["--kv-format", "nvfp4", "--disable-ane"],
        env: { SPLASH_LOG_LEVEL: "info" }, request_params: { temperature: 0.1 },
        tuning: { source: "splash_auto", answer_class: "exact", mode: "quick" },
      },
    }),
    makeDeepLinkCase({
      artifactId: "contract-ninfer-8b", modelTitle: "Ninfer 8B", engine: "ninfer",
      launchConfig: { context_size: 16384, memory_override: true, startup_args: ["--kv-dtype", "int8"] },
    }),
  ];
}

const PARITY_SUBMISSION_BASE = {
  schema_version: "community-submission.v1" as const, source_manifest_sha256: "a".repeat(64),
  artifact_id: "contract-parity-q4", engine: "llama-cpp", backend: "metal",
  suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3",
  reasoning_mode: "off" as const, speed_metric: "decode_tps" as const,
  speed_tps: 55.2, passed: 90, total: 100, pass_rate: 0.9, peak_mem_bytes: 12_000_000_000,
  hardware_label: "Apple M4 Max 64GB", hardware_class: "apple-m4-max-64gb",
};

const APPLE_TITLE_CASE_RE = /^Apple M[1-9]\d*(?: (?:Pro|Max|Ultra))?$/;

export function verifyHardwareSpecParity(): void {
  const validSpecs = [
    { input: { vendor: "apple", accelerator: "unified", chip_family: "Apple M4 Max", ram_gb: 64 }, expectedChip: "Apple M4 Max", expectedRam: 64 },
    { input: { vendor: "apple", accelerator: "unified", chip_family: "Apple M5 Pro", ram_gb: 48.5 }, expectedChip: "Apple M5 Pro", expectedRam: 48.5 },
    { input: { vendor: "apple", accelerator: "unified", chip_family: "Apple M3 Ultra", ram_gb: 192 }, expectedChip: "Apple M3 Ultra", expectedRam: 192 },
    { input: { vendor: "apple", accelerator: "unified", chip_family: "Apple M4 MAX", ram_gb: 38.84 }, expectedChip: "Apple M4 Max", expectedRam: 38.8 },
    { input: { vendor: "nvidia", accelerator: "gpu", chip_family: "RTX 4090", ram_gb: 64.2, vram_gb: 24.0 }, expectedChip: "RTX 4090", expectedRam: 64.2 },
  ];
  for (const tc of validSpecs) {
    const payload = { ...PARITY_SUBMISSION_BASE, hardware_spec: tc.input };
    const edge = parseCommunitySubmission(payload);
    const zod = communitySubmissionInputSchema.parse(payload);
    if (edge.hardware_spec?.chip_family !== tc.expectedChip || edge.hardware_spec?.ram_gb !== tc.expectedRam) {
      throw new Error(`Edge hardware_spec mismatch for ${JSON.stringify(tc.input)}: got ${JSON.stringify(edge.hardware_spec)}`);
    }
    if (JSON.stringify(edge.hardware_spec) !== JSON.stringify(zod.hardware_spec)) {
      throw new Error(`Edge vs Zod hardware_spec drift: edge=${JSON.stringify(edge.hardware_spec)} zod=${JSON.stringify(zod.hardware_spec)}`);
    }
  }
  const invalidSpecs: unknown[] = [
    { vendor: "apple", accelerator: "unified", ram_gb: 0 },
    { vendor: "apple", accelerator: "unified", ram_gb: -16 },
    { vendor: "apple", accelerator: "unified", chip_family: "Apple\u0000M4" },
    { vendor: "unknown", accelerator: "gpu" },
  ];
  for (const bad of invalidSpecs) {
    const payload = { ...PARITY_SUBMISSION_BASE, hardware_spec: bad };
    let edgeRejected = false;
    try {
      const parsed = parseCommunitySubmission(payload);
      edgeRejected = !parsed;
    } catch {
      edgeRejected = true;
    }
    if (!edgeRejected || communitySubmissionInputSchema.safeParse(payload).success) {
      throw new Error(`Expected both Edge and Zod to reject invalid hardware_spec: ${JSON.stringify(bad)}`);
    }
  }
}

export function verifyNulByteRejectionParity(): void {
  const stringFields = [
    "artifact_id", "model_source_ref", "model_title", "model_quantization",
    "model_publisher", "suite", "bundle_version", "hardware_label", "note",
  ] as const;
  for (const field of stringFields) {
    const payload = { ...PARITY_SUBMISSION_BASE, [field]: `bad\u0000${field}` };
    let edgeRejected = false;
    try {
      const parsed = parseCommunitySubmission(payload);
      edgeRejected = !parsed;
    } catch {
      edgeRejected = true;
    }
    if (!edgeRejected || communitySubmissionInputSchema.safeParse(payload).success) {
      throw new Error(`Expected both Edge and Zod to reject NUL byte in ${field}`);
    }
  }
}

function validateEmittedPayloads(rawPayloads: unknown): ValidSubmission[] {
  if (!Array.isArray(rawPayloads) || rawPayloads.length < 7) {
    throw new Error(`expected at least 7 emitted Go payloads, got ${Array.isArray(rawPayloads) ? rawPayloads.length : typeof rawPayloads}`);
  }
  const validated: ValidSubmission[] = [];
  for (let i = 0; i < rawPayloads.length; i += 1) {
    const raw = rawPayloads[i];
    const edgeParsed = parseCommunitySubmission(raw);
    const zodParsed = communitySubmissionInputSchema.parse(raw);
    if (JSON.stringify(edgeParsed) !== JSON.stringify(zodParsed)) {
      throw new Error(`Edge vs Zod validator drift on emitted payload[${i}] (suite=${edgeParsed.suite})`);
    }
    validated.push(edgeParsed);
  }
  const suites = new Set(validated.map((item) => item.suite));
  for (const reqSuite of ["zh-core", "zh-vision", "zh-os-ops", "zh-svg-pelican", "agent-interaction"]) {
    if (!suites.has(reqSuite)) throw new Error(`emitted payloads missing required suite: ${reqSuite}`);
  }
  if (
    !validated.some(
      (p) =>
        p.suite === "agent-interaction" &&
        p.agent_metrics !== null &&
        p.agent_metrics.total_tool_calls === 0 &&
        p.agent_metrics.protocol_errors > 0 &&
        p.agent_metrics.completion_status === "tool_protocol_error",
    )
  ) {
    throw new Error("emitted payloads missing agent-interaction tool_protocol_error case");
  }
  if (
    !validated.some(
      (p) =>
        p.suite === "zh-svg-pelican" &&
        p.svg_outputs.some((o) => o.svg.includes("<![CDATA[") && o.svg.includes("<style>")),
    )
  ) {
    throw new Error("emitted payloads missing zh-svg-pelican CDATA style case");
  }
  if (
    !validated.some(
      (p) =>
        p.hardware_spec?.vendor === "apple" &&
        typeof p.hardware_spec.chip_family === "string" &&
        APPLE_TITLE_CASE_RE.test(p.hardware_spec.chip_family),
    )
  ) {
    throw new Error("emitted payloads missing Apple Title Case hardware_spec.chip_family");
  }
  return validated;
}

async function ingestAndQueryAggregates(
  websiteDir: string,
  submissions: ValidSubmission[],
): Promise<{ rawAggregatesText: string; aggregateRows: Array<Record<string, unknown>> }> {
  const dataDir = await mkdtemp(path.join(tmpdir(), "evolocal-roundtrip-pg-"));
  const port = await allocateLoopbackPort();
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: false,
  });

  await pg.initialise();
  await pg.start();
  const connectionString = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  const admin = new Client({ connectionString });
  await admin.connect();

  try {
    await admin.query(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
      CREATE TABLE auth.identities (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        provider text NOT NULL,
        provider_id text NOT NULL,
        identity_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
    `);
    await runMigrations(connectionString, path.resolve(websiteDir, "drizzle"));

    const runAs = async <T>(
      role: "anon" | "authenticated" | "service_role",
      uid: string | null,
      fn: (c: Client) => Promise<T>,
    ): Promise<T> => {
      await admin.query("BEGIN");
      try {
        await admin.query(`SET LOCAL ROLE ${role}`);
        await admin.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
        const res = await fn(admin);
        await admin.query("COMMIT");
        return res;
      } catch (err) {
        await admin.query("ROLLBACK");
        throw err;
      }
    };

    await admin.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [USER_A, USER_B]);
    await admin.query(
      `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
       ($1, 'github', 'gh-rt-a', '{"user_name":"alice","name":"Alice","avatar_url":""}'::jsonb),
       ($2, 'github', 'gh-rt-b', '{"user_name":"bob","name":"Bob","avatar_url":""}'::jsonb)`,
      [USER_A, USER_B],
    );
    await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
    await runAs("authenticated", USER_B, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
    await admin.query(
      "UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id IN ($1, $2)",
      [USER_A, USER_B],
    );

    const bucketCounts = new Map<string, number>();
    for (const sub of submissions) {
      const key = `${sub.suite}|${sub.artifact_id}|${sub.agent_id ?? ""}`;
      const seen = bucketCounts.get(key) ?? 0;
      bucketCounts.set(key, seen + 1);
      const userId = seen % 2 === 0 ? USER_A : USER_B;
      const res = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r",
        [userId, JSON.stringify(sub)],
      );
      const body = asRecord(res.rows[0]?.r);
      if (!body || body.http_status !== 201 || body.outcome !== "created" || body.status !== "approved") {
        throw new Error(`ingest_benchmark_submission failed for ${sub.suite}/${sub.artifact_id}: ${JSON.stringify(body)}`);
      }
    }

    const svgRes = await runAs("anon", null, (c) => c.query("SELECT case_id, svg FROM public.public_benchmark_svgs"));
    if (svgRes.rows.length !== 1 || !String(svgRes.rows[0]?.svg ?? "").includes("<![CDATA[")) {
      throw new Error(`expected 1 persisted CDATA pelican SVG, got ${svgRes.rows.length}`);
    }

    const aggRes = await runAs("anon", null, (c) =>
      c.query(
        `SELECT COALESCE(json_agg(t), '[]'::json)::text AS payload
         FROM (SELECT * FROM public.public_community_aggregates ORDER BY suite ASC, artifact_id ASC, agent_id ASC, context_tier ASC) t`,
      ),
    );
    const rawAggregatesText = String(aggRes.rows[0]?.payload ?? "[]");
    return { rawAggregatesText, aggregateRows: parseAggregateRows(rawAggregatesText) };
  } finally {
    await admin.end().catch(() => {});
    await pg.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
}

export async function verifyCrossRepoRoundtrip(
  websiteDir: string,
  inferyardDir: string,
): Promise<CrossRepoRoundtripResult> {
  const workDir = await mkdtemp(path.join(tmpdir(), "evolocal-cross-repo-rt-"));
  const bridgeArgs = ["test", "-count=1", "./internal/community", "-run", "^TestCrossRepoContractBridge$"];
  try {
    const emitPath = path.join(workDir, "emitted-payloads.json");
    verifyHardwareSpecParity();
    verifyNulByteRejectionParity();
    await runGoCommand(inferyardDir, bridgeArgs, { INFERYARD_CONTRACT_BRIDGE: "emit", INFERYARD_CONTRACT_OUT: emitPath });

    const validated = validateEmittedPayloads(JSON.parse(await readFile(emitPath, "utf8")));
    const { rawAggregatesText, aggregateRows } = await ingestAndQueryAggregates(websiteDir, validated);

    const coreAgg = aggregateRows.find((r) => r.suite === "zh-core" && r.artifact_id === "contract-qwen3-8b-q4");
    if (!coreAgg || coreAgg.median_peak_mem_bytes !== 1001.5 || coreAgg.median_peak_gpu_mem_bytes !== 2001.5) {
      throw new Error(`expected zh-core fractional medians 1001.5/2001.5, got ${JSON.stringify(coreAgg)}`);
    }
    const agentAgg = aggregateRows.find((r) => r.suite === "agent-interaction" && r.artifact_id === "contract-qwen3-coder-30b-q4");
    if (
      !agentAgg ||
      agentAgg.median_peak_mem_bytes !== 1610612735.5 ||
      agentAgg.median_peak_gpu_mem_bytes !== 8589934591.5 ||
      agentAgg.agent_id !== "dima" ||
      agentAgg.context_tier !== 204800
    ) {
      throw new Error(`expected agent-interaction fractional medians & bucket metadata, got ${JSON.stringify(agentAgg)}`);
    }

    const aggVerifyPath = path.join(workDir, "aggregates-verify.json");
    await writeFile(
      aggVerifyPath,
      JSON.stringify({
        raw_aggregates: JSON.parse(rawAggregatesText),
        expectations: [
          {
            artifact_id: "contract-qwen3-8b-q4", suite: "zh-core", agent_id: "", context_tier: 0,
            expected_median_peak_mem_bytes: 1002, expected_median_peak_gpu_mem_bytes: 2002,
            expected_sample_count: 2, require_launch_config: true,
            require_category_pass_rates: true, require_median_agent_metrics: false,
          },
          {
            artifact_id: "contract-qwen3-coder-30b-q4", suite: "agent-interaction", agent_id: "dima", context_tier: 204800,
            expected_median_peak_mem_bytes: 1610612736, expected_median_peak_gpu_mem_bytes: 8589934592,
            expected_sample_count: 2, require_launch_config: false,
            require_category_pass_rates: false, require_median_agent_metrics: true,
          },
        ],
      }),
      "utf8",
    );
    await runGoCommand(inferyardDir, bridgeArgs, { INFERYARD_CONTRACT_BRIDGE: "verify-aggregates", INFERYARD_CONTRACT_IN: aggVerifyPath });

    const deepLinks = buildDeepLinkRoundtripCases();
    const deepLinkPath = path.join(workDir, "deeplinks-verify.json");
    await writeFile(deepLinkPath, JSON.stringify(deepLinks), "utf8");
    await runGoCommand(inferyardDir, bridgeArgs, { INFERYARD_CONTRACT_BRIDGE: "verify-deeplinks", INFERYARD_CONTRACT_IN: deepLinkPath });

    return {
      emittedCount: validated.length,
      suites: [...new Set(validated.map((s) => s.suite))].sort(),
      aggregateCount: aggregateRows.length,
      deepLinkCount: deepLinks.length,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
