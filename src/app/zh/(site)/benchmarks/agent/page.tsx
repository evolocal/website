import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("agent", "zh");
}

export default function ZhAgentBenchmarksPage() {
  return <BenchmarksTrackPageView track="agent" locale="zh" />;
}
