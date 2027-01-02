import { HomePageView } from "@/views/home-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("home", "zh");
export default bindPageProps(HomePageView, { locale: "zh" });
