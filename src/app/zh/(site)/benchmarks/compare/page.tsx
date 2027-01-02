import { BenchmarksComparePageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-compare", "zh");
export default bindPageProps(BenchmarksComparePageView, { locale: "zh" });
