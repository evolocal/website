import { connection } from "next/server";

import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";
import { getAgentSkillArtifact } from "@/modules/agent-ready/skills";

export async function GET(
  request: Request,
  context: { params: Promise<{ name: string }> },
) {
  await connection();
  const { name } = await context.params;
  const siteUrl = resolveRuntimeSiteUrl(request);
  const skill = getAgentSkillArtifact(siteUrl, name);
  if (!skill) {
    return new Response("Skill not found\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  return new Response(skill.content, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
