import { connection } from "next/server";

import {
  createSnapshotAgentDataProvider,
  loadAgentSiteSnapshot,
} from "@/modules/agent-ready/dynamic-provider";
import { handleMcpRequest } from "@/modules/agent-ready/mcp";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";

async function respond(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  if (request.method === "OPTIONS" || request.method === "GET") {
    const emptyProvider = createSnapshotAgentDataProvider({
      tools: [],
      toolDetails: [],
      blogEn: [],
      blogZh: [],
      feed: [],
      benchmarks: [],
      generatedAt: new Date().toISOString(),
    });
    return handleMcpRequest(request, emptyProvider, siteUrl);
  }
  const snapshot = await loadAgentSiteSnapshot();
  const provider = createSnapshotAgentDataProvider(snapshot);
  return handleMcpRequest(request, provider, siteUrl);
}

export const POST = respond;
export const GET = respond;
export const OPTIONS = respond;
