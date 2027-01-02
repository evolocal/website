import { listStaticToolSlugs } from "@/modules/static/static-params";
import { buildToolDetailMetadata, ToolDetailPageView } from "@/views/tool-detail-page";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export async function generateStaticParams() {
  return listStaticToolSlugs();
}

export const generateMetadata = ({ params }: Props) => buildToolDetailMetadata(params, "en");

export default function ToolPage({ params }: Props) {
  return <ToolDetailPageView params={params} locale="en" />;
}
