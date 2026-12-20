import { connection } from "next/server";

import { buildMcpServerCard } from "@/modules/agent-ready/discovery";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";

function respondHeaders() {
  return {
    "Content-Type": "application/mcp-server-card+json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=3600",
  };
}

export async function GET(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  return new Response(JSON.stringify(buildMcpServerCard(siteUrl), null, 2), {
    headers: respondHeaders(),
  });
}

export async function HEAD() {
  await connection();
  return new Response(null, { headers: respondHeaders() });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    },
  });
}
