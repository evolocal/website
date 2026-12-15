import Link from "next/link";
import { Rss, Search } from "lucide-react";

import "./site-chrome.css";
import { FooterWordmark } from "@/components/site/footer-wordmark";
import { BrandLogo, BrandWordmark } from "@/components/ui/brand-logo";
import { asRoute } from "@/lib/routes";
import { INFERYARD_DOWNLOAD_URL, INFERYARD_REPO_URL, SITE } from "@/lib/site";

const FOOTER_COLUMNS = [
  {
    heading: "导航",
    links: [
      { href: "/directory", label: "工具目录" },
      { href: "/benchmarks", label: "实测榜单" },
      { href: "/blog", label: "博客" },
      { href: "/feed", label: "最新动态" },
    ],
  },
  {
    heading: "InferYard",
    links: [
      { href: "/#inferyard", label: "项目介绍" },
      { href: INFERYARD_DOWNLOAD_URL, label: "下载 Studio", external: true },
      { href: INFERYARD_REPO_URL, label: "GitHub", external: true },
    ],
  },
  {
    heading: "关于",
    links: [
      { href: "/about", label: "关于本站" },
      { href: "/feedback", label: "问题反馈" },
      { href: "/search", label: "站内搜索" },
      { href: "/blog/feed.xml", label: "博客 RSS", external: true },
      { href: "/sitemap.xml", label: "站点地图", external: true },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="v-footer">
      <div className="v-chrome-container">
        <div className="v-footer__top">
          <div className="v-footer__brand-col">
            <Link href="/" className="v-footer__brand group/brand">
              <BrandLogo size={24} className="v-footer__brand-logo" />
              <BrandWordmark />
            </Link>
            <p className="v-footer__bio">把 AI 跑在自己的设备上。</p>
          </div>

          <div className="v-footer__cols">
            {FOOTER_COLUMNS.map((col) => (
              <nav key={col.heading} aria-label={col.heading} className="v-footer__col">
                <h2 className="v-footer__col-title">{col.heading}</h2>
                <ul className="v-footer__col-list">
                  {col.links.map((item) => (
                    <li key={item.href}>
                      {"external" in item && item.external ? (
                        <a href={item.href} className="v-footer__col-link">
                          {item.label}
                        </a>
                      ) : (
                        <Link href={asRoute(item.href)} className="v-footer__col-link">
                          {item.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="v-footer__bar">
          <p className="v-footer__copy">© 2026 {SITE.name}</p>
          <div className="v-footer__utils">
            <Link href="/search" className="v-footer__icon-btn" aria-label="站内搜索" title="站内搜索">
              <Search size={15} strokeWidth={1.6} aria-hidden="true" />
            </Link>
            <a href="/feed.xml" className="v-footer__icon-btn" aria-label="RSS 订阅" title="RSS 订阅">
              <Rss size={15} strokeWidth={1.6} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      <div className="v-chrome-container v-footer__wordmark-shell">
        <FooterWordmark />
      </div>
    </footer>
  );
}
