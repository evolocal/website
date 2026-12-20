import { connection } from "next/server";

import { buildApiCatalog } from "@/modules/agent-ready/discovery";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";

export async function GET(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  return new Response(JSON.stringify(buildApiCatalog(siteUrl), null, 2), {
    headers: {
      "Content-Type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
