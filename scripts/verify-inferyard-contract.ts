import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { buildAgentSkillsBundle } from "../src/modules/agent-ready/skills";
import {
  INFERYARD_RELEASE_MANIFEST_URL,
  parseInferYardReleaseManifest,
} from "../src/modules/community/inferyard-release";
import {
  DEFAULT_CATALOG_BUNDLE_URL,
  DEFAULT_CATALOG_META_URL,
  fetchOfficialCatalogSha256,
  parseOfficialCatalogBundle,
  parseOfficialCatalogMeta,
} from "../src/modules/community/official-catalog";
import { sha256HexSync } from "../src/modules/community/sha256";
import { runGoCommand, verifyCrossRepoRoundtrip } from "./lib/cross-repo-roundtrip";

const execFileAsync = promisify(execFile);
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const LIVE_TIMEOUT_MS = 15_000;
const LIVE_SITE_ORIGIN = "https://evolocal.ai";
const WEBSITE_ROOT = path.resolve(path.dirname(import.meta.filename), "..");

export interface CrossRepoContractSummary {
  id: string;
  producer: string;
  consumer: string;
  endpoint: string;
  artifact_contract: string;
}

export interface TopologyCrossRepoResult {
  contractCount: number;
  contractIds: string[];
}

export interface VerifyContractOptions {
  inferyardDir: string | null;
  liveSmoke: boolean;
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

function asObject(raw: unknown, label: string): Record<string, unknown> {
  if (!isRecord(raw)) throw new Error(`${label} must be a JSON object`);
  return raw;
}

export function parseVerifyArgs(argv: string[]): VerifyContractOptions {
  let inferyardDir: string | null = null;
  let liveSmoke = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--live-smoke") {
      liveSmoke = true;
    } else if (arg === "--inferyard-dir") {
      const value = argv[++i]?.trim();
      if (!value || value.startsWith("--")) throw new Error("--inferyard-dir requires a directory path");
      inferyardDir = value;
    } else if (arg?.startsWith("--inferyard-dir=")) {
      const value = arg.slice("--inferyard-dir=".length).trim();
      if (!value) throw new Error("--inferyard-dir requires a directory path");
      inferyardDir = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { inferyardDir, liveSmoke };
}

export function extractSha256Hex(raw: string): string | null {
  const token = raw.trim().split(/\s+/)[0] ?? "";
  return SHA256_HEX.test(token) ? token.toLowerCase() : null;
}

export function verifyCatalogMetaPayload(
  raw: unknown,
  expected?: { sha256?: string; bytes?: number },
): { sha256: string; familyCount: number; evidenceArtifactCount: number } {
  const doc = asObject(raw, "catalog-meta.json");
  if (doc.schema_version !== 1 || doc.definition !== "catalog-bundle-meta.v1") {
    throw new Error(`Unexpected catalog-meta header: ${String(doc.schema_version)} / ${String(doc.definition)}`);
  }
  const sha256 = typeof doc.sha256 === "string" && SHA256_HEX.test(doc.sha256) ? doc.sha256.toLowerCase() : null;
  if (!sha256) throw new Error("catalog-meta.json missing valid 64-hex sha256");
  if (expected?.sha256 && sha256 !== expected.sha256.toLowerCase()) throw new Error("catalog-meta sha256 mismatch");
  if (typeof doc.bytes !== "number" || !Number.isInteger(doc.bytes) || doc.bytes <= 0) throw new Error("catalog-meta invalid bytes");
  if (expected?.bytes !== undefined && doc.bytes !== expected.bytes) throw new Error("catalog-meta bytes mismatch");
  const familyCount = typeof doc.family_count === "number" ? doc.family_count : 0;
  const evidenceArtifactCount = typeof doc.evidence_artifact_count === "number" ? doc.evidence_artifact_count : 0;
  if (familyCount <= 0 || evidenceArtifactCount <= 0) throw new Error("catalog-meta counts must be positive");
  return { sha256, familyCount, evidenceArtifactCount };
}

export function verifyVersionsPayload(raw: unknown): { toolVersion: string; schemaVersion: number } {
  const doc = asObject(raw, "inferyard --versions");
  const toolVersion = typeof doc.tool_version === "string" ? doc.tool_version.trim() : "";
  const schemaVersion = typeof doc.schema_version === "number" ? doc.schema_version : -1;
  if (!toolVersion) throw new Error("inferyard --versions missing non-empty tool_version");
  if (!Number.isInteger(schemaVersion) || schemaVersion <= 0) throw new Error("inferyard --versions invalid schema_version");
  return { toolVersion, schemaVersion };
}

export function verifyStudioReportSchema(raw: unknown): { id: string } {
  const doc = asObject(raw, "studio_report schema");
  const id = typeof doc.$id === "string" ? doc.$id.trim() : "";
  if (!id || !id.includes("studio_report")) throw new Error(`Unexpected studio_report $id: ${String(doc.$id)}`);
  if (!doc.properties || typeof doc.properties !== "object") throw new Error("studio_report schema missing properties");
  return { id };
}

export function verifySkillConfigBindEndpoint(skillMarkdown: string): void {
  const matches = [...skillMarkdown.matchAll(/config\s+bind\b[^\n]*?--endpoint\s+(\S+)/g)];
  if (matches.length === 0) {
    throw new Error("benchmark-and-submit-model SKILL.md missing config bind --endpoint example");
  }
  for (const match of matches) {
    const rawEndpoint = (match[1] ?? "").replace(/[`'",;]+$/g, "");
    if (/\/v1\/?$/i.test(rawEndpoint)) {
      throw new Error(
        `benchmark-and-submit-model SKILL.md config bind --endpoint must not include /v1 suffix: ${rawEndpoint}`,
      );
    }
  }
}

export function verifyAgentSkillEndpointContract(siteUrl = LIVE_SITE_ORIGIN): void {
  const bundle = buildAgentSkillsBundle(siteUrl);
  const skill = bundle.artifacts.find((item) => item.name === "benchmark-and-submit-model");
  if (!skill) {
    throw new Error("missing benchmark-and-submit-model skill artifact");
  }
  verifySkillConfigBindEndpoint(skill.content);
}

export function verifyLiveBenchmarksHtml(html: string, locale: "en" | "zh"): void {
  const expectedLang = locale === "zh" ? "zh-CN" : "en";
  const marker = locale === "zh" ? "实测榜单" : "Benchmarks";
  if (html.length < 1000) throw new Error(`Live benchmarks (${locale}) HTML too short (${html.length} bytes)`);
  if (!new RegExp(`<html\\s[^>]*lang="${expectedLang}"`, "i").test(html)) {
    throw new Error(`Live benchmarks (${locale}) HTML missing lang="${expectedLang}"`);
  }
  if (!html.includes(marker) || !html.includes("EvoLocal Lab")) {
    throw new Error(`Live benchmarks (${locale}) HTML missing marker "${marker}"`);
  }
}

async function verifyCatalogPair(bundleBytes: Uint8Array, metaText: string, label: string) {
  const computedSha = sha256HexSync(bundleBytes);
  const meta = verifyCatalogMetaPayload(JSON.parse(metaText), { sha256: computedSha, bytes: bundleBytes.length });
  const stubFetch: typeof fetch = async () => new Response(metaText, { status: 200 });
  const parsedSha = await fetchOfficialCatalogSha256({
    metaUrl: DEFAULT_CATALOG_META_URL,
    fetchImpl: stubFetch,
  });
  if (parsedSha !== computedSha) throw new Error(`${label} fetchOfficialCatalogSha256 mismatch`);
  const bundleDoc: unknown = JSON.parse(new TextDecoder().decode(bundleBytes));
  const artifactCount = Object.keys(parseOfficialCatalogMeta(bundleDoc)).length;
  const benchmarkCount = parseOfficialCatalogBundle(bundleDoc).length;
  if (artifactCount === 0 || benchmarkCount === 0) {
    throw new Error(`${label} catalog parsed empty (artifacts=${artifactCount}, benchmarks=${benchmarkCount})`);
  }
  return { sha256: computedSha, artifactCount, benchmarkCount, familyCount: meta.familyCount };
}

async function runGo(inferyardDir: string, args: string[]): Promise<string> {
  return runGoCommand(inferyardDir, args);
}

function extractCrossRepoContracts(raw: unknown, label: string): Map<string, CrossRepoContractSummary> {
  const doc = asObject(raw, label);
  if (!Array.isArray(doc.cross_repo_contracts) || doc.cross_repo_contracts.length === 0) {
    throw new Error(`${label} missing non-empty cross_repo_contracts array`);
  }
  const map = new Map<string, CrossRepoContractSummary>();
  for (const item of doc.cross_repo_contracts) {
    const rec = asObject(item, `${label} contract entry`);
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const producer = typeof rec.producer === "string" ? rec.producer.trim() : "";
    const consumer = typeof rec.consumer === "string" ? rec.consumer.trim() : "";
    const endpoint = typeof rec.endpoint === "string" ? rec.endpoint.trim() : "";
    const artifactContract = typeof rec.artifact_contract === "string" ? rec.artifact_contract.trim() : "";
    if (!id || !producer || !consumer || !endpoint || !artifactContract) {
      throw new Error(`${label} contract entry missing required fields (id=${id || "<empty>"})`);
    }
    if (map.has(id)) {
      throw new Error(`${label} duplicate cross_repo_contracts id: ${id}`);
    }
    map.set(id, {
      id,
      producer,
      consumer,
      endpoint,
      artifact_contract: artifactContract,
    });
  }
  return map;
}

export async function verifyTopologyCrossRepoContracts(
  websiteDir: string,
  inferyardDir: string,
): Promise<TopologyCrossRepoResult> {
  const websiteSchemaPath = path.join(websiteDir, "topology", "topology.schema.json");
  const inferyardSchemaPath = path.join(inferyardDir, "topology", "topology.schema.json");
  const websiteTopologyPath = path.join(websiteDir, "topology", "topology.json");
  const inferyardTopologyPath = path.join(inferyardDir, "topology", "topology.json");

  const [websiteSchema, inferyardSchema, websiteTopoText, inferyardTopoText] = await Promise.all([
    readFile(websiteSchemaPath),
    readFile(inferyardSchemaPath),
    readFile(websiteTopologyPath, "utf8"),
    readFile(inferyardTopologyPath, "utf8"),
  ]);

  if (Buffer.compare(websiteSchema, inferyardSchema) !== 0) {
    throw new Error("topology/topology.schema.json differs between website and inferyard repositories");
  }

  const websiteContracts = extractCrossRepoContracts(
    JSON.parse(websiteTopoText),
    "website topology.json",
  );
  const inferyardContracts = extractCrossRepoContracts(
    JSON.parse(inferyardTopoText),
    "inferyard topology.json",
  );

  for (const id of websiteContracts.keys()) {
    if (!inferyardContracts.has(id)) {
      throw new Error(`cross_repo_contracts mismatch: "${id}" missing in inferyard topology.json`);
    }
  }
  for (const id of inferyardContracts.keys()) {
    if (!websiteContracts.has(id)) {
      throw new Error(`cross_repo_contracts mismatch: "${id}" missing in website topology.json`);
    }
  }

  for (const [id, left] of websiteContracts.entries()) {
    const right = inferyardContracts.get(id);
    if (!right) {
      throw new Error(`cross_repo_contracts mismatch: "${id}" missing in inferyard topology.json`);
    }
    for (const field of ["producer", "consumer", "endpoint", "artifact_contract"] as const) {
      if (left[field] !== right[field]) {
        throw new Error(
          `cross_repo_contracts "${id}" field "${field}" mismatch: website="${left[field]}" vs inferyard="${right[field]}"`,
        );
      }
    }
  }

  const contractIds = [...websiteContracts.keys()].sort();
  return { contractCount: contractIds.length, contractIds };
}

async function verifyInferyardRepo(inferyardDir: string): Promise<string[]> {
  const resolved = path.resolve(inferyardDir);
  if (!(await stat(resolved)).isDirectory()) throw new Error(`inferyard directory not found: ${resolved}`);
  const topology = await verifyTopologyCrossRepoContracts(WEBSITE_ROOT, resolved);
  const commit = await execFileAsync("git", ["rev-parse", "HEAD"], { cwd: resolved })
    .then(({ stdout }) => stdout.trim())
    .catch(() => "0".repeat(40));

  const tempDir = await mkdtemp(path.join(tmpdir(), "evolocal-inferyard-contract-"));
  try {
    const bundlePath = path.join(tempDir, "catalog.bundle.json");
    const shaPath = path.join(tempDir, "catalog.bundle.json.sha256");
    const metaPath = path.join(tempDir, "catalog-meta.json");
    await runGo(resolved, [
      "run", "./cmd/inferyard", "catalog", "build-bundle", "--models-dir", "models",
      "--out", bundlePath, "--sha256-out", shaPath, "--meta-out", metaPath, "--source-commit", commit,
    ]);
    const [bundleBuf, shaText, metaText] = await Promise.all([
      readFile(bundlePath), readFile(shaPath, "utf8"), readFile(metaPath, "utf8"),
    ]);
    const cat = await verifyCatalogPair(new Uint8Array(bundleBuf), metaText, "local");
    if (extractSha256Hex(shaText) !== cat.sha256) throw new Error("local catalog.bundle.json.sha256 mismatch");

    const versions = verifyVersionsPayload(JSON.parse(await runGo(resolved, ["run", "./cmd/inferyard", "--versions"])));
    const schema = verifyStudioReportSchema(
      JSON.parse(await runGo(resolved, ["run", "./cmd/inferyard", "--schema", "studio_report"])),
    );
    const engineOut = await runGo(resolved, ["run", "./cmd/inferyard", "engine", "verify-catalog", "--file", "engines/verified.json"]);
    const families = asObject(asObject(JSON.parse(engineOut), "engine verify-catalog").details, "engine details").families;
    if (typeof families !== "number" || families <= 0) throw new Error(`Invalid engine families: ${String(families)}`);
    const roundtrip = await verifyCrossRepoRoundtrip(WEBSITE_ROOT, resolved);
    verifyAgentSkillEndpointContract(LIVE_SITE_ORIGIN);
    return [
      `local topology: schema parity OK, ${topology.contractCount} cross-repo contracts verified`,
      `local catalog: ${cat.artifactCount} artifacts, ${cat.benchmarkCount} benchmarks, ${cat.familyCount} families (sha256=${cat.sha256.slice(0, 12)})`,
      `local cli: tool_version=${versions.toolVersion}, studio_report=${schema.id}, engine_families=${families}`,
      `local roundtrip: ${roundtrip.emittedCount} payloads (${roundtrip.suites.join(",")}), ${roundtrip.aggregateCount} aggregates (.5 verified), ${roundtrip.deepLinkCount} deep links`,
      "local skill contract: benchmark-and-submit-model config bind --endpoint verified (no /v1)",
    ];
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function fetchChecked(url: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { "User-Agent": "EvoLocal-Contract-Verifier/1" },
    signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res;
}

async function verifyLiveSmoke(): Promise<string[]> {
  const [releaseRes, metaRes, bundleRes, enRes, zhRes] = await Promise.all([
    fetchChecked(INFERYARD_RELEASE_MANIFEST_URL), fetchChecked(DEFAULT_CATALOG_META_URL),
    fetchChecked(DEFAULT_CATALOG_BUNDLE_URL), fetchChecked(`${LIVE_SITE_ORIGIN}/benchmarks`),
    fetchChecked(`${LIVE_SITE_ORIGIN}/zh/benchmarks`),
  ]);
  const release = parseInferYardReleaseManifest(await releaseRes.json());
  if (!release || Object.keys(release.assets).length === 0) throw new Error("Invalid live release manifest");
  const cat = await verifyCatalogPair(new Uint8Array(await bundleRes.arrayBuffer()), await metaRes.text(), "live");
  verifyLiveBenchmarksHtml(await enRes.text(), "en");
  verifyLiveBenchmarksHtml(await zhRes.text(), "zh");
  return [
    `live release: ${release.tagName} (${Object.keys(release.assets).join(", ")})`,
    `live catalog: ${cat.artifactCount} artifacts, ${cat.benchmarkCount} benchmarks (sha256=${cat.sha256.slice(0, 12)})`,
    "live pages: /benchmarks & /zh/benchmarks HTTP 200",
  ];
}

async function main(): Promise<void> {
  const opts = parseVerifyArgs(process.argv.slice(2));
  if (!opts.inferyardDir && !opts.liveSmoke) {
    throw new Error("Usage: tsx scripts/verify-inferyard-contract.ts [--inferyard-dir <path>] [--live-smoke]");
  }
  const summary: string[] = [];
  if (opts.inferyardDir) summary.push(...(await verifyInferyardRepo(opts.inferyardDir)));
  if (opts.liveSmoke) summary.push(...(await verifyLiveSmoke()));
  for (const line of summary) console.log(`[verify:cross-repo] OK ${line}`);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch((error) => {
    console.error(`[verify:cross-repo] FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
