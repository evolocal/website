import { PelicanPageView } from "@/views/pelican-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("benchmarks-pelican", "en");
export default bindPageProps(PelicanPageView, { locale: "en" });
