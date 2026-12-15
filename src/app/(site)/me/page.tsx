import type { Metadata } from "next";

import { buildMeMetadata, MePageView } from "@/views/me-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildMeMetadata("en");
}

export default function MePage() {
  return <MePageView locale="en" />;
}
