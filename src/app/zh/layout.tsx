import type { Metadata } from "next";
import type { ReactNode } from "react";

import { LocaleProvider } from "@/lib/i18n/context";
import { getSiteMeta } from "@/lib/site";

const ZH_SITE = getSiteMeta("zh");

export const metadata: Metadata = {
  title: {
    default: `${ZH_SITE.name} · ${ZH_SITE.title}`,
    template: `%s · ${ZH_SITE.name}`,
  },
  description: ZH_SITE.description,
};

export default function ZhLayout({ children }: { children: ReactNode }) {
  return <LocaleProvider locale="zh">{children}</LocaleProvider>;
}
