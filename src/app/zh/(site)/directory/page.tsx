import type { Metadata } from "next";

import { buildDirectoryMetadata, DirectoryPageView } from "@/views/directory-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildDirectoryMetadata("zh");
}

export default function ZhDirectoryPage() {
  return <DirectoryPageView locale="zh" />;
}
