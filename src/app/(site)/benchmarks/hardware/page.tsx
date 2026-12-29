import type { Metadata } from "next";

import {
  BenchmarksHardwarePageView,
  buildHardwareMatrixMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildHardwareMatrixMetadata("en");
}

export default function HardwareBenchmarksPage() {
  return <BenchmarksHardwarePageView locale="en" />;
}
