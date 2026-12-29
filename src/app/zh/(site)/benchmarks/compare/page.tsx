import type { Metadata } from "next";

import {
  BenchmarksComparePageView,
  buildCompareMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildCompareMetadata("zh");
}

export default function ZhCompareBenchmarksPage() {
  return <BenchmarksComparePageView locale="zh" />;
}
