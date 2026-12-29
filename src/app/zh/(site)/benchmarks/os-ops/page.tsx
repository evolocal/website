import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("os-ops", "zh");
}

export default function ZhOsOpsBenchmarksPage() {
  return <BenchmarksTrackPageView track="os-ops" locale="zh" />;
}
