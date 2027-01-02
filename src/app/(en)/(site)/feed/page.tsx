import { FeedPageView } from "@/views/feed-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("feed", "en");
export default bindPageProps(FeedPageView, { locale: "en" });
