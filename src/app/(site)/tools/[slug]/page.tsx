import type { Metadata } from "next";

import { buildToolDetailMetadata, ToolDetailPageView } from "@/views/tool-detail-page";

type Props = PageProps<"/tools/[slug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return buildToolDetailMetadata(params, "en");
}

export default function ToolPage({ params }: Props) {
  return <ToolDetailPageView params={params} locale="en" />;
}
