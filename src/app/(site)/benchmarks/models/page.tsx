import type { Metadata } from "next";

import {
  BenchmarksModelPageView,
  buildModelProfileMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildModelProfileMetadata("en");
}

export default function ModelBenchmarksPage() {
  return <BenchmarksModelPageView locale="en" />;
}
