import { expect } from "vitest";

import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { parseCommunitySubmission } from "../../supabase/functions/inferyard-submit/validate";

export function parseBothAccept(payload: Record<string, unknown>) {
  const edgeOut = parseCommunitySubmission(payload);
  const zodOut = communitySubmissionInputSchema.parse(payload);
  expect(edgeOut).toEqual(zodOut);
  return edgeOut;
}

export function expectBothAccept(payload: Record<string, unknown>): void {
  const edgeOut = parseCommunitySubmission(payload);
  const zodOut = communitySubmissionInputSchema.parse(payload);
  expect(edgeOut).toEqual(zodOut);
}
