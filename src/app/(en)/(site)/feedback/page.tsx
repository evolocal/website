import { FeedbackPageView } from "@/views/feedback-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("feedback", "en");
export default bindPageProps(FeedbackPageView, { locale: "en" });
