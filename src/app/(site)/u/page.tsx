import type { Metadata } from "next";

import { buildUserSpaceMetadata, UserSpacePageView } from "@/views/user-space-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildUserSpaceMetadata("en");
}

export default function PublicUserSpacePage() {
  return <UserSpacePageView locale="en" />;
}
