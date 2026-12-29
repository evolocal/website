import type { Metadata } from "next";

import {
  BenchmarksHardwarePageView,
  buildHardwareMatrixMetadata,
} from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildHardwareMatrixMetadata("zh");
}

export default function ZhHardwareBenchmarksPage() {
  return <BenchmarksHardwarePageView locale="zh" />;
}
