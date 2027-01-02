import { BenchmarksPageView } from "@/views/benchmarks-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks", "en");
export default bindPageProps(BenchmarksPageView, { locale: "en" });
