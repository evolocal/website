import type { Metadata } from "next";

import { BenchmarksTrackPageView, buildTrackMetadata } from "@/views/benchmarks-hub-pages";

export async function generateMetadata(): Promise<Metadata> {
  return buildTrackMetadata("os-ops", "en");
}

export default function OsOpsBenchmarksPage() {
  return <BenchmarksTrackPageView track="os-ops" locale="en" />;
}
