import { connection } from "next/server";

import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";
import { buildAgentSkillsBundle } from "@/modules/agent-ready/skills";

export async function GET(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  const { index } = buildAgentSkillsBundle(siteUrl);
  return new Response(JSON.stringify(index, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
