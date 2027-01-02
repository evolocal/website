import { NotFoundContent } from "@/components/site/not-found-content";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

export default function ZhNotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader locale="zh" />
      <main className="page-container flex-1">
        <NotFoundContent locale="zh" />
      </main>
      <SiteFooter locale="zh" />
    </div>
  );
}
