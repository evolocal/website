import { BenchmarksSubmissionsPageView } from "@/views/benchmarks-hub-pages";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-submissions", "en");
export default bindPageProps(BenchmarksSubmissionsPageView, { locale: "en" });
