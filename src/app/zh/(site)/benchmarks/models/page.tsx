import { BenchmarksModelPageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-models", "zh");
export default bindPageProps(BenchmarksModelPageView, { locale: "zh" });
