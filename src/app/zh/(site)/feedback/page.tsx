import { FeedbackPageView } from "@/views/feedback-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("feedback", "zh");
export default bindPageProps(FeedbackPageView, { locale: "zh" });
