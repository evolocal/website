import type { Metadata } from "next";

import {
  BenchmarksModelPageView,
  buildModelProfileMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildModelProfileMetadata("zh");
}

export default function ZhModelBenchmarksPage() {
  return <BenchmarksModelPageView locale="zh" />;
}
