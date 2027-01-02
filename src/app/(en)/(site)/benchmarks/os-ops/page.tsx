import { BenchmarksTrackPageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-os-ops", "en");
export default bindPageProps(BenchmarksTrackPageView, { track: "os-ops", locale: "en" });
