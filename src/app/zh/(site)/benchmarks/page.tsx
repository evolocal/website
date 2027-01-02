import { BenchmarksPageView } from "@/views/benchmarks-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks", "zh");
export default bindPageProps(BenchmarksPageView, { locale: "zh" });
