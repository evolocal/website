import type { Metadata } from "next";

import { buildPelicanMetadata, PelicanPageView } from "@/views/pelican-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildPelicanMetadata("en");
}

export default function PelicanBenchmarksPage() {
  return <PelicanPageView locale="en" />;
}
