"use client";

import Link from "next/link";
import { LogOut } from "lucide-react";
import { usePathname } from "next/navigation";

import { useMounted } from "@/lib/mounted";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo, BrandWordmark } from "@/components/ui/brand-logo";

const ITEMS = [
  { href: "/admin", label: "概览", exact: true },
  { href: "/admin/queue", label: "待审池" },
  { href: "/admin/benchmarks", label: "测评审核" },
  { href: "/admin/feedback", label: "反馈" },
  { href: "/admin/tools", label: "工具" },
  { href: "/admin/topics", label: "专题" },
  { href: "/admin/sources", label: "来源" },
  { href: "/admin/runs", label: "抓取记录" },
] as const;

function NavList({ pathname }: { pathname: string | null }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-6 gap-y-1">
      {ITEMS.map((item) => {
        const active = pathname !== null && ("exact" in item ? pathname === item.href : pathname.startsWith(item.href));
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex py-2 font-mono text-xs leading-none tracking-[0.16em] uppercase transition-colors hover:text-ink",
                active ? "text-ink underline underline-offset-[6px]" : "text-bar-muted",
              )}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NavWithPathname() {
  return <NavList pathname={usePathname()} />;
}

export function AdminHeader({
  adminLogin,
  onSignOut,
  signingOut = false,
}: {
  adminLogin?: string;
  onSignOut?: () => void | Promise<void>;
  signingOut?: boolean;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-rule-strong bg-bar text-bar-fg">
      <div className="page-container flex flex-wrap items-center gap-x-5 gap-y-2 py-3 lg:h-[72px] lg:py-0">
        <Link
          href="/"
          className="group/brand inline-flex items-center gap-2 text-[1.0625rem] leading-none whitespace-nowrap text-ink no-underline"
        >
          <BrandLogo size={24} className="shrink-0" />
          <BrandWordmark />
        </Link>
        <span className="font-mono text-xs leading-none tracking-[0.16em] text-ink-3 uppercase">管理后台</span>

        <nav aria-label="后台导航" className="order-3 w-full sm:order-2 sm:w-auto">
          {useMounted() ? <NavWithPathname /> : <NavList pathname={null} />}
        </nav>

        <div className="order-2 ml-auto flex items-center gap-2 sm:order-3">
          {adminLogin && (
            <Link
              href="/me"
              className="hidden border border-rule px-2 py-1 font-mono text-xs leading-none text-ink-2 no-underline transition-colors hover:border-ink hover:text-ink sm:inline-flex"
            >
              @{adminLogin}
            </Link>
          )}
          <ThemeToggle />
          {onSignOut && (
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void onSignOut()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 px-3 font-mono text-xs leading-none tracking-[0.16em] text-bar-muted uppercase transition-colors hover:text-ink disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              {signingOut ? "退出中" : "退出登录"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
