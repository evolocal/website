import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { INFERYARD_RELEASE_MANIFEST_URL } from "@/lib/site";
import {
  DEFAULT_CATALOG_BUNDLE_URL,
  DEFAULT_CATALOG_META_URL,
} from "@/modules/community/official-catalog";
import {
  discoverEdgeFunctionDirs,
  EDGE_FUNCTION_REGISTRY,
} from "../../scripts/lib/supabase-sync";
import { FEEDBACK_SCHEMA_VERSION } from "../../supabase/functions/inferyard-feedback/validate";

const ROOT = process.cwd();
const TOPOLOGY_PATH = path.join(ROOT, "topology", "topology.json");
const SCHEMA_PATH = path.join(ROOT, "topology", "topology.schema.json");

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

const nodeSchema = z
  .object({
    id: z.string().regex(ID_RE),
    kind: z.enum([
      "client",
      "cli",
      "desktop_app",
      "daemon",
      "edge_worker",
      "web_server",
      "database",
      "edge_function",
      "object_storage",
      "cron_job",
      "ci_workflow",
      "external_service",
    ]),
    runtime: z.string().min(1),
    exposure: z.enum([
      "public",
      "loopback",
      "lan",
      "mesh_vpn",
      "private_network",
      "ci_ephemeral",
    ]),
    endpoints: z.array(z.string().min(1)),
    source_refs: z.array(z.string().min(1)).min(1),
  })
  .strict();

const edgeSchema = z
  .object({
    id: z.string().regex(ID_RE),
    from: z.string().regex(ID_RE),
    to: z.string().regex(ID_RE),
    protocol: z.enum([
      "https",
      "http",
      "postgres",
      "s3_https",
      "rpc_tcp",
      "tsnet_mesh",
      "udp_broadcast",
      "github_api",
      "stdio",
    ]),
    auth: z.enum([
      "none",
      "bearer_jwt",
      "bearer_secret",
      "session_cookie",
      "oauth_github",
      "hmac_or_token",
      "aws_sigv4",
      "tls_mutual_or_pairing",
      "service_role_key",
      "local_socket",
    ]),
    data_contract: z.string().min(1),
    source_refs: z.array(z.string().min(1)).min(1),
  })
  .strict();

const deploymentSchema = z
  .object({
    id: z.string().regex(ID_RE),
    mode: z.enum([
      "static_edge",
      "dynamic_standalone",
      "supabase_backend",
      "release_artifacts",
      "catalog_cdn",
      "install_scripts_cdn",
      "engine_mirror_cdn",
      "ci_verification",
    ]),
    trigger: z.string().min(1),
    target: z.string().min(1),
    workflows: z.array(z.string().min(1)),
    source_refs: z.array(z.string().min(1)).min(1),
  })
  .strict();

const crossRepoContractSchema = z
  .object({
    id: z.string().regex(ID_RE),
    producer: z.enum(["evolocal/inferyard", "evolocal/website"]),
    consumer: z.enum(["evolocal/inferyard", "evolocal/website"]),
    endpoint: z.string().min(1),
    artifact_contract: z.string().min(1),
    source_refs: z.array(z.string().min(1)).min(1),
  })
  .strict();

const topologySchema = z
  .object({
    schema_version: z.literal(1),
    system: z.literal("evolocal-lab"),
    repository: z.literal("evolocal/website"),
    nodes: z.array(nodeSchema).min(1),
    edges: z.array(edgeSchema).min(1),
    deployments: z.array(deploymentSchema).min(1),
    cross_repo_contracts: z.array(crossRepoContractSchema),
  })
  .strict();

function extractWorkerObjectLiteral(source: string): ts.ObjectLiteralExpression {
  const sf = ts.createSourceFile("cloudflare.config.ts", source, ts.ScriptTarget.Latest, true);
  let workerObj: ts.ObjectLiteralExpression | null = null;
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "worker" &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      workerObj = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!workerObj) throw new Error("worker object literal not found in cloudflare.config.ts");
  return workerObj;
}

function getPropertyInitializer(
  obj: ts.ObjectLiteralExpression,
  name: string,
): ts.Expression | undefined {
  for (const prop of obj.properties) {
    if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === name) {
      return prop.initializer;
    }
  }
  return undefined;
}

describe("executable network & deployment topology", () => {
  const rawSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as Record<string, unknown>;
  const rawTopology = JSON.parse(readFileSync(TOPOLOGY_PATH, "utf8")) as unknown;
  const topology = topologySchema.parse(rawTopology);

  it("validates topology.schema.json metadata and topology.json structure", () => {
    expect(existsSync(SCHEMA_PATH)).toBe(true);
    expect(rawSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(rawSchema.$id).toBe("urn:evolocal:schema:v1:topology");
    expect(topology.schema_version).toBe(1);
    expect(topology.system).toBe("evolocal-lab");
    expect(topology.repository).toBe("evolocal/website");
  });

  it("maintains unique IDs, valid edge endpoints, and existing source_refs and workflows on disk", () => {
    const assertUnique = (ids: string[], label: string): void => {
      const seen = new Set<string>();
      for (const id of ids) {
        expect(seen.has(id), `duplicate ${label} id: ${id}`).toBe(false);
        seen.add(id);
      }
    };

    const nodeIds = new Set(topology.nodes.map((n) => n.id));
    assertUnique(
      topology.nodes.map((n) => n.id),
      "node",
    );
    assertUnique(
      topology.edges.map((e) => e.id),
      "edge",
    );
    assertUnique(
      topology.deployments.map((d) => d.id),
      "deployment",
    );
    assertUnique(
      topology.cross_repo_contracts.map((c) => c.id),
      "cross_repo_contract",
    );

    for (const edge of topology.edges) {
      expect(nodeIds.has(edge.from), `edge ${edge.id} unknown from=${edge.from}`).toBe(true);
      expect(nodeIds.has(edge.to), `edge ${edge.id} unknown to=${edge.to}`).toBe(true);
    }

    const allRefs = [
      ...topology.nodes.flatMap((n) => n.source_refs),
      ...topology.edges.flatMap((e) => e.source_refs),
      ...topology.deployments.flatMap((d) => [...d.source_refs, ...d.workflows]),
      ...topology.cross_repo_contracts.flatMap((c) => c.source_refs),
    ];

    for (const ref of allRefs) {
      const fullPath = path.join(ROOT, ref);
      expect(existsSync(fullPath), `missing topology source_ref on disk: ${ref}`).toBe(true);
      expect(statSync(fullPath).isFile(), `topology source_ref is not a file: ${ref}`).toBe(true);
    }
  });

  it("matches cloudflare.config.ts edge worker settings bidirectionally", () => {
    const source = readFileSync(path.join(ROOT, "cloudflare.config.ts"), "utf8");
    const workerObj = extractWorkerObjectLiteral(source);

    const entrypoint = getPropertyInitializer(workerObj, "entrypoint");
    expect(entrypoint && ts.isStringLiteral(entrypoint) ? entrypoint.text : null).toBe(
      "./worker/index.ts",
    );

    const workersDev = getPropertyInitializer(workerObj, "workersDev");
    expect(workersDev?.kind).toBe(ts.SyntaxKind.FalseKeyword);

    const previewUrls = getPropertyInitializer(workerObj, "previewUrls");
    expect(previewUrls?.kind).toBe(ts.SyntaxKind.TrueKeyword);

    const domains = getPropertyInitializer(workerObj, "domains");
    expect(domains && ts.isArrayLiteralExpression(domains)).toBe(true);
    const domainValues =
      domains && ts.isArrayLiteralExpression(domains)
        ? domains.elements.filter(ts.isStringLiteral).map((el) => el.text)
        : [];
    expect(domainValues).toEqual(["evolocal.ai"]);

    const edgeNode = topology.nodes.find((n) => n.id === "cloudflare-edge-worker");
    expect(edgeNode).toMatchObject({ id: "cloudflare-edge-worker" });
    expect(edgeNode!.endpoints).toContain("https://evolocal.ai");
    expect(edgeNode!.source_refs).toContain("cloudflare.config.ts");
    expect(edgeNode!.source_refs).toContain("worker/index.ts");
  });

  it("matches docker-compose.yml standalone services, ports, and cron ingest endpoint", () => {
    const compose = readFileSync(path.join(ROOT, "docker-compose.yml"), "utf8");
    expect(compose).toMatch(/^\s{2}db:/m);
    expect(compose).toMatch(/^\s{2}app:/m);
    expect(compose).toMatch(/^\s{2}cron:/m);
    expect(compose).toContain(":5432");
    expect(compose).toContain(":3000");
    expect(compose).toContain("/api/cron/ingest");

    const dbNode = topology.nodes.find((n) => n.id === "docker-postgres");
    const webNode = topology.nodes.find((n) => n.id === "nextjs-web-server");
    const cronNode = topology.nodes.find((n) => n.id === "docker-cron-ingest");
    expect(dbNode?.endpoints.some((e) => e.includes("5432"))).toBe(true);
    expect(webNode?.endpoints.some((e) => e.includes("3000"))).toBe(true);
    expect(cronNode?.endpoints.some((e) => e.includes("/api/cron/ingest"))).toBe(true);
  });

  it("matches Supabase Edge Function registry and disk directories 1:1", () => {
    const registeredSlugs = EDGE_FUNCTION_REGISTRY.map((entry) => entry.slug).sort();
    const diskSlugs = discoverEdgeFunctionDirs(path.join(ROOT, "supabase", "functions"));
    expect(diskSlugs).toEqual(registeredSlugs);

    const topoEdgeFnEndpoints = topology.nodes
      .filter((n) => n.kind === "edge_function")
      .flatMap((n) => n.endpoints)
      .sort();
    const expectedEndpoints = registeredSlugs.map((slug) => `/functions/v1/${slug}`).sort();
    expect(topoEdgeFnEndpoints).toEqual(expectedEndpoints);
  });

  it("matches R2 catalog and release manifest constants against cross_repo_contracts", () => {
    const byId = new Map(topology.cross_repo_contracts.map((c) => [c.id, c]));
    expect(byId.get("r2-official-catalog-bundle")?.endpoint).toBe(DEFAULT_CATALOG_BUNDLE_URL);
    expect(byId.get("r2-official-catalog-meta")?.endpoint).toBe(DEFAULT_CATALOG_META_URL);
    expect(byId.get("r2-inferyard-release-manifest")?.endpoint).toBe(
      INFERYARD_RELEASE_MANIFEST_URL,
    );

    const expectedContractIds = [
      "catalog-publish-triggers-website-deploy",
      "r2-inferyard-release-manifest",
      "r2-official-catalog-bundle",
      "r2-official-catalog-meta",
      "supabase-community-benchmark-submit",
      "supabase-community-feedback",
      "supabase-public-benchmarks",
    ];
    expect([...byId.keys()].sort()).toEqual(expectedContractIds);

    expect(byId.get("supabase-community-benchmark-submit")).toMatchObject({
      producer: "evolocal/website",
      consumer: "evolocal/inferyard",
      endpoint: "/functions/v1/inferyard-submit",
      artifact_contract: "community-submission.v1",
    });
    expect(byId.get("supabase-community-feedback")).toMatchObject({
      producer: "evolocal/website",
      consumer: "evolocal/inferyard",
      endpoint: "/functions/v1/inferyard-feedback",
      artifact_contract: FEEDBACK_SCHEMA_VERSION,
    });
    expect(byId.get("supabase-public-benchmarks")).toMatchObject({
      producer: "evolocal/website",
      consumer: "evolocal/inferyard",
      endpoint: "/functions/v1/public-benchmarks",
      artifact_contract: "public-benchmarks.v1",
    });

    const edgesById = new Map(topology.edges.map((e) => [e.id, e]));
    expect(edgesById.get("inferyard-to-benchmark-submit")?.data_contract).toBe(
      "community-submission.v1",
    );
    expect(edgesById.get("inferyard-to-feedback-submit")?.data_contract).toBe(
      FEEDBACK_SCHEMA_VERSION,
    );
    expect(edgesById.get("browser-to-feedback-api")?.data_contract).toBe(FEEDBACK_SCHEMA_VERSION);
  });

  it("covers every .github/workflows/*.yml file 1:1 in deployments[*].workflows", () => {
    const workflowsDir = path.join(ROOT, ".github", "workflows");
    const diskWorkflows = readdirSync(workflowsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
      .map((entry) => `.github/workflows/${entry.name}`)
      .sort();

    const declaredWorkflows = [
      ...new Set(topology.deployments.flatMap((d) => d.workflows)),
    ].sort();

    expect(declaredWorkflows).toEqual(diskWorkflows);
  });
});
