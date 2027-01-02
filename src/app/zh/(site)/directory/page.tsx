import { DirectoryPageView } from "@/views/directory-page";
import { createSitePageMetadata } from "@/views/page-metadata";
import { bindPageProps } from "@/views/route-helpers";

export const metadata = createSitePageMetadata("directory", "zh");
export default bindPageProps(DirectoryPageView, { locale: "zh" });
