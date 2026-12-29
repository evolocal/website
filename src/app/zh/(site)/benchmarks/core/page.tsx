import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("core", "zh");
}

export default function ZhCoreBenchmarksPage() {
  return <BenchmarksTrackPageView track="core" locale="zh" />;
}
