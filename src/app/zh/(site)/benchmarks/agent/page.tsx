import { BenchmarksTrackPageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-agent", "zh");
export default bindPageProps(BenchmarksTrackPageView, { track: "agent", locale: "zh" });
