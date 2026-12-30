import type { Metadata } from "next";

import { buildDirectoryMetadata, DirectoryPageView } from "@/views/directory-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildDirectoryMetadata("en");
}

export default function DirectoryPage() {
  return <DirectoryPageView locale="en" />;
}
