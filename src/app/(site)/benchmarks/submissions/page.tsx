import type { Metadata } from "next";

import {
  BenchmarksSubmissionsPageView,
  buildSubmissionsMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildSubmissionsMetadata("en");
}

export default function SubmissionsBenchmarksPage() {
  return <BenchmarksSubmissionsPageView locale="en" />;
}
