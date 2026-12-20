import { connection } from "next/server";

import { CONTENT_SIGNAL_DIRECTIVE, DISCOVERY_LINK_HEADER } from "@/modules/agent-ready/constants";
import { loadAgentSiteSnapshot } from "@/modules/agent-ready/dynamic-provider";
import { renderLlmsFullTxt } from "@/modules/agent-ready/markdown";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";

export async function GET(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  const snapshot = await loadAgentSiteSnapshot();
  const body = renderLlmsFullTxt(snapshot, siteUrl);

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Signal": CONTENT_SIGNAL_DIRECTIVE,
      Link: DISCOVERY_LINK_HEADER,
      "Cache-Control": "public, max-age=300, must-revalidate",
    },
  });
}
