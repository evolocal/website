import { connection } from "next/server";

import { renderRobotsTxt } from "@/modules/agent-ready/discovery";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";

export async function GET(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  return new Response(renderRobotsTxt(siteUrl), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
