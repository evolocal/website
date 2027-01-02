import { SearchPageView } from "@/views/search-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("search", "zh");
export default bindPageProps(SearchPageView, { locale: "zh" });
