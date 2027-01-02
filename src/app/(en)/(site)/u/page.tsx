import { UserSpacePageView } from "@/views/user-space-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("u", "en");
export default bindPageProps(UserSpacePageView, { locale: "en" });
