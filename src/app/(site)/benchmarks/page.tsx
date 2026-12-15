import type { Metadata } from "next";

import { BenchmarksPageView, buildBenchmarksMetadata } from "@/views/benchmarks-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildBenchmarksMetadata("en");
}

export default function BenchmarksPage() {
  return <BenchmarksPageView locale="en" />;
}
