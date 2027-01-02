import { BlogIndexPageView } from "@/views/blog-list-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("blog", "zh");
export default bindPageProps(BlogIndexPageView, { locale: "zh" });
