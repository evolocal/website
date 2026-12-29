import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("core", "en");
}

export default function CoreBenchmarksPage() {
  return <BenchmarksTrackPageView track="core" locale="en" />;
}
