import { connection } from "next/server";

import {
  createSnapshotAgentDataProvider,
  loadAgentSiteSnapshot,
} from "@/modules/agent-ready/dynamic-provider";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";
import { handleAgentSearchRequest } from "@/modules/agent-ready/search";

async function respond(request: Request) {
  await connection();
  const siteUrl = resolveRuntimeSiteUrl(request);
  const snapshot = await loadAgentSiteSnapshot();
  const provider = createSnapshotAgentDataProvider(snapshot);
  return handleAgentSearchRequest(request, provider, siteUrl);
}

export const GET = respond;
export const HEAD = respond;
export const OPTIONS = respond;
