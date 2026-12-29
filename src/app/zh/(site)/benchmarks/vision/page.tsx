import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("vision", "zh");
}

export default function ZhVisionBenchmarksPage() {
  return <BenchmarksTrackPageView track="vision" locale="zh" />;
}
