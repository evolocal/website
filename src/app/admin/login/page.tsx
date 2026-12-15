import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";

import { AdminLoginCard } from "@/components/admin/admin-login-card";
import { BrandLogo } from "@/components/ui/brand-logo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "登录管理后台", robots: { index: false, follow: false } };

export default function AdminLoginPage() {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-rule-strong bg-bar text-bar-fg">
        <div className="page-container flex h-[72px] items-center gap-x-5">
          <Link
            href="/"
            aria-label={`${SITE.name} 首页`}
            className="inline-flex items-center leading-none whitespace-nowrap text-ink no-underline"
          >
            <BrandLogo className="h-[22px]" />
          </Link>
          <span className="font-mono text-xs leading-none tracking-[0.16em] text-ink-3 uppercase">管理后台</span>
        </div>
      </header>

      <main className="page-container w-full flex-1">
        <div className="mx-auto max-w-[28rem] py-16 lg:py-24">
          <h1 className="font-display text-[32px] leading-[1.15] tracking-[-0.02em]">登录管理后台</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
            使用已授权的 GitHub 账号登录，在线审核动态与社区测评、维护工具目录和专题，并一键触发抓取与线上发布。
          </p>
          <div className="mt-8 border-t border-rule-strong pt-8">
            <Suspense fallback={<p className="font-mono text-xs text-ink-3">正在加载登录入口...</p>}>
              <AdminLoginCard />
            </Suspense>
          </div>
        </div>
      </main>
    </>
  );
}
