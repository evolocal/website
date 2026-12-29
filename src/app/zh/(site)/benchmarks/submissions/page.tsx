import type { Metadata } from "next";

import {
  BenchmarksSubmissionsPageView,
  buildSubmissionsMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildSubmissionsMetadata("zh");
}

export default function ZhSubmissionsBenchmarksPage() {
  return <BenchmarksSubmissionsPageView locale="zh" />;
}
