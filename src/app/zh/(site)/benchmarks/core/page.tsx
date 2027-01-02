import { BenchmarksTrackPageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-core", "zh");
export default bindPageProps(BenchmarksTrackPageView, { track: "core", locale: "zh" });
