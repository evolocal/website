import { BenchmarksHardwarePageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-hardware", "zh");
export default bindPageProps(BenchmarksHardwarePageView, { locale: "zh" });
