import { BenchmarksComparePageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-compare", "en");
export default bindPageProps(BenchmarksComparePageView, { locale: "en" });
