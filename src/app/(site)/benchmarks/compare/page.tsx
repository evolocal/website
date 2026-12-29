import type { Metadata } from "next";

import {
  BenchmarksComparePageView,
  buildCompareMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildCompareMetadata("en");
}

export default function CompareBenchmarksPage() {
  return <BenchmarksComparePageView locale="en" />;
}
