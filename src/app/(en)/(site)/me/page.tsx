import { MePageView } from "@/views/me-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("me", "en");
export default bindPageProps(MePageView, { locale: "en" });
