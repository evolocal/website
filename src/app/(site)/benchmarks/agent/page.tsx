import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("agent", "en");
}

export default function AgentBenchmarksPage() {
  return <BenchmarksTrackPageView track="agent" locale="en" />;
}
