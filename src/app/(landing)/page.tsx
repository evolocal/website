import type { Metadata } from "next";

import { buildHomeMetadata, HomePageView } from "@/views/home-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildHomeMetadata("en");
}

export default function HomePage() {
  return <HomePageView locale="en" />;
}
