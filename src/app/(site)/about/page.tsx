import type { Metadata } from "next";

import { AboutPageView, buildAboutMetadata } from "@/views/about-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildAboutMetadata("en");
}

export default function AboutPage() {
  return <AboutPageView locale="en" />;
}
