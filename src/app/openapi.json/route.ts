import { connection } from "next/server";

import { buildOpenApiDocument } from "@/modules/agent-ready/discovery";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";

export async function GET(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  return new Response(JSON.stringify(buildOpenApiDocument(siteUrl), null, 2), {
    headers: {
      "Content-Type": "application/openapi+json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
