import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, FolderGit2, MessageSquareWarning } from "lucide-react";

import { asRoute } from "@/lib/routes";
import { SITE } from "@/lib/site";
import type { DocsPagerLink } from "./docs-types";

const HELP_CHANNELS = [
  {
    href: SITE.issuesUrl,
    title: "在 GitHub Issues 反馈",
    description: "报告错漏、补充硬件实测或建议新专题。",
    icon: MessageSquareWarning,
  },
  {
    href: SITE.communityUrl,
    title: "访问 EvoLocal Lab 社区",
    description: "查看开源仓库、数据源码与后续更新。",
    icon: FolderGit2,
  },
] as const;

export function DocsArticleEnd({
  previous,
  next,
}: {
  previous?: DocsPagerLink | null;
  next?: DocsPagerLink | null;
}) {
  return (
    <div className="docs-end">
      <section className="docs-help" aria-labelledby="docs-help-title">
        <div className="docs-help__intro">
          <h2 id="docs-help-title" className="docs-help__title">
            还有疑问？
          </h2>
          <p className="docs-help__desc">
            如果这篇方案还没解决你的场景，或发现工具与参数已经变化，可以通过以下渠道直接反馈。
          </p>
        </div>
        <ul className="docs-help__channels">
          {HELP_CHANNELS.map((channel) => {
            const Icon = channel.icon;
            return (
              <li key={channel.href}>
                <a
                  href={channel.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="docs-help__channel"
                >
                  <span className="docs-help__channel-head">
                    <Icon size={15} strokeWidth={1.5} aria-hidden="true" className="docs-help__icon" />
                    <span className="docs-help__channel-title">{channel.title}</span>
                    <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" className="docs-help__ext" />
                  </span>
                  <span className="docs-help__channel-desc">{channel.description}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>

      {(previous || next) && (
        <nav aria-label="相邻页面" className="docs-pager">
          {previous ? (
            <Link href={asRoute(previous.href)} className="docs-pager__link docs-pager__link--prev">
              <span className="docs-pager__label">
                <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
                {previous.label}
              </span>
              <span className="docs-pager__title">{previous.title}</span>
            </Link>
          ) : (
            <span aria-hidden="true" />
          )}

          {next ? (
            <Link href={asRoute(next.href)} className="docs-pager__link docs-pager__link--next">
              <span className="docs-pager__label">
                {next.label}
                <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <span className="docs-pager__title">{next.title}</span>
            </Link>
          ) : (
            <span aria-hidden="true" />
          )}
        </nav>
      )}
    </div>
  );
}
