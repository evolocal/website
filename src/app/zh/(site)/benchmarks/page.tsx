import type { Metadata } from "next";

import { BenchmarksPageView, buildBenchmarksMetadata } from "@/views/benchmarks-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildBenchmarksMetadata("zh");
}

export default function ZhBenchmarksPage() {
  return <BenchmarksPageView locale="zh" />;
}
