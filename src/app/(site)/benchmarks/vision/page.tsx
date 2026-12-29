import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("vision", "en");
}

export default function VisionBenchmarksPage() {
  return <BenchmarksTrackPageView track="vision" locale="en" />;
}
