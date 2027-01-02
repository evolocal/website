import type { Metadata } from "next";

import ZhNotFound from "@/app/zh/not-found";
import { getCommonMessages } from "@/lib/i18n/messages/common";

export const metadata: Metadata = {
  title: getCommonMessages("zh").notFound.title,
  robots: { index: false, follow: false },
};

export default function ZhStatic404Page() {
  return <ZhNotFound />;
}
