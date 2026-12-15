import type { Metadata } from "next";

import { buildUserSpaceMetadata, UserSpacePageView } from "@/views/user-space-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildUserSpaceMetadata("zh");
}

export default function ZhPublicUserSpacePage() {
  return <UserSpacePageView locale="zh" />;
}
