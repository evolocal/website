import Link from "next/link";

const ENTRIES = [
  { href: "/", label: "首页" },
  { href: "/directory", label: "工具目录" },
  { href: "/benchmarks", label: "实测榜单" },
  { href: "/search", label: "搜索" },
] as const;

export function NotFoundContent() {
  return (
    <div className="py-24">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="font-display text-[32px] leading-[1.2] tracking-[-0.02em] sm:text-[44px]">这一页不在目录里</h1>
        <span className="font-mono text-xs leading-5 tracking-[0.16em] text-ink-3">404</span>
      </div>
      <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-ink-2">
        地址可能写错了，或者这条内容已经下线。可以从下面几个入口继续。
      </p>
      <ul className="mt-8 flex flex-wrap gap-3">
        {ENTRIES.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="inline-flex items-center border border-ink px-3 py-1.5 text-sm leading-6 text-ink transition-colors hover:bg-ink hover:text-paper"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
