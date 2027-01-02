import { AboutPageView } from "@/views/about-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("about", "zh");
export default bindPageProps(AboutPageView, { locale: "zh" });
