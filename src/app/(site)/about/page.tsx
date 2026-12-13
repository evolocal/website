import Link from "next/link";
import { ArrowUpRight, FolderGit2, MessageSquarePlus, MessageSquareWarning, Rss } from "lucide-react";
import type { Metadata } from "next";
import type { CSSProperties } from "react";

import "./about.css";
import "./about-sections.css";
import { AboutMotionController } from "@/components/about/about-motion";
import { AboutSeal } from "@/components/about/about-seal";
import { QualitySignalShowcase, type QualityStageItem } from "@/components/about/signal-filter-canvas";
import { CropMarks } from "@/components/ui/crop-marks";
import { asRoute } from "@/lib/routes";
import { SITE, SITE_URL } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(SITE_URL),
    title: "关于本站",
    description: "Local AI Club 关注本地与自托管 AI：这里收录什么、如何核实事实，以及明确不做什么。",
    alternates: { canonical: "/about" },
  };
}

const PILLAR_BANDS = [
  {
    index: "01",
    href: "/directory",
    title: "工具目录",
    description:
      "收录推理引擎、聊天客户端、本地知识库、编程助手、图像与语音等应用，支持按分类、平台、算力门槛、收费方式与开源状态筛选。",
  },
  {
    index: "02",
    href: "/topics",
    title: "技术方案",
    description:
      "用长文与对比表讲清各条路线的取舍，涵盖新手入门、推理引擎、量化格式、硬件选型、本地知识库、编程 Agent、图像生成与语音。",
  },
  {
    index: "03",
    href: "/blog",
    title: "博客",
    description:
      "本站独家原创长文与实战拆解，围绕显存、带宽、量化与推理细节算清真实边界，并提供独立 RSS 订阅。",
  },
  {
    index: "04",
    href: "/feed",
    title: "最新动态",
    description:
      "持续跟进官方博客、版本发布、论文与社区讨论，支持按专题、来源和类型筛选，并提供 RSS 订阅。",
  },
] as const;

const QUALITY_STAGES: readonly QualityStageItem[] = [
  {
    index: "01",
    name: "固定来源跟进",
    gateLabel: "来源筛选",
    desc: "动态仅从持续维护的来源池定时获取，不在全网漫无目的地抓取资讯。",
  },
  {
    index: "02",
    name: "分级发布与整理",
    gateLabel: "审核归类",
    desc: "少数官方核心渠道的更新直接发布；其余内容经筛选核对后上线，补充中文标题与导读并归入对应专题。",
  },
  {
    index: "03",
    name: "标明核实日期与出处",
    gateLabel: "回链呈现",
    desc: "每个工具条目均标注对照官方资料核对的日期。项目信息会随版本变化，详情页始终保留官网、仓库与文档链接，以原文为准。",
  },
];

const INCLUSION_GATES = [
  {
    index: "01",
    title: "仅限本地或自托管",
    desc: "项目须直接服务于在本地设备或自托管环境运行 AI，纯云端服务不收。",
  },
  {
    index: "02",
    title: "保持活跃维护",
    desc: "仍有持续提交或版本发布，不收录长期停更或无人维护的项目。",
  },
  {
    index: "03",
    title: "事实可查证",
    desc: "许可证、支持平台与核心定位都能对照官网、仓库或官方文档确认。",
  },
  {
    index: "04",
    title: "同类择优",
    desc: "按实际可用性与维护质量取舍，不为扩充条目数凑量。",
  },
] as const;

const REFUSALS = [
  {
    index: "01",
    title: "不搬运原文",
    desc: "站内只提供中文导览与对比，原文与项目资料始终保留在官方出处。",
  },
  {
    index: "02",
    title: "不给唯一结论",
    desc: "不同硬件与场景各有取舍，差异与实测数据摊在台面上，结论留给读者判断。",
  },
  {
    index: "03",
    title: "不发无据数字",
    desc: "显存门槛、上下文与授权条款均以官方文档为准，不凭印象估数。",
  },
  {
    index: "04",
    title: "不追短期传闻",
    desc: "不为制造热度反复转载未经验证的消息，把版面留给可复现的本地实践。",
  },
] as const;

const EXIT_CHANNELS = [
  {
    href: "/feedback",
    name: "站内反馈",
    desc: "登录后提交问题反馈、功能建议或模型需求并跟踪处理进展",
    icon: MessageSquarePlus,
    kind: "internal",
  },
  {
    href: "/feed.xml",
    name: "RSS 订阅",
    desc: "订阅站内已发布的全部动态",
    icon: Rss,
    kind: "rss",
  },
  {
    href: SITE.issuesUrl,
    name: "GitHub Issues",
    desc: "提交条目勘误、硬件实测或专题建议",
    icon: MessageSquareWarning,
    kind: "external",
  },
  {
    href: SITE.repoUrl,
    name: "开源仓库",
    desc: "查看站点源码与维护记录",
    icon: FolderGit2,
    kind: "external",
  },
] as const;

export default function AboutPage() {
  return (
    <div className="ab-page">
      <AboutMotionController />

      <header data-header-banner className="ab-hero">
        <div className="ab-hero__copy">
          <h1 className="ab-hero__title">
            <span className="ab-hero__line">
              <span className="ab-hero__line-inner">把 AI 跑在自己的设备上，</span>
            </span>
            <span className="ab-hero__line">
              <span className="ab-hero__line-inner ab-hero__line-inner--accent">
                把选型依据摊在台面上。
              </span>
            </span>
          </h1>

          <p className="ab-hero__lead">
            {SITE.name} 只关注本地与自托管 AI。站内收敛为四块内容：可按条件筛选的工具目录、讲清取舍的技术方案、本站独家原创博客，以及持续跟进的一线动态。
          </p>
        </div>

        <div className="ab-hero__seal-wrap" aria-hidden="true">
          <CropMarks />
          <AboutSeal className="ab-seal" />
        </div>
      </header>

      <section className="ab-chapter" aria-labelledby="ab-pillars-heading" data-reveal="">
        <div className="ab-chapter__head">
          <h2 id="ab-pillars-heading" className="ab-chapter__title">
            这里有什么
          </h2>
          <span className="ab-chapter__note">站内结构</span>
        </div>

        <ol className="ab-bands">
          {PILLAR_BANDS.map((band, idx) => (
            <li
              key={band.href}
              className="ab-bands__item"
              data-reveal="stagger"
              style={{ "--stagger": idx } as CSSProperties}
            >
              <Link href={asRoute(band.href)} className="ab-band">
                <span className="ab-band__num">{band.index}</span>
                <h3 className="ab-band__title">{band.title}</h3>
                <p className="ab-band__desc">{band.description}</p>
                <ArrowUpRight size={17} strokeWidth={1.5} aria-hidden="true" className="ab-band__arrow" />
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="ab-chapter ab-chapter--ruled" aria-labelledby="ab-quality-heading" data-reveal="">
        <QualitySignalShowcase stages={QUALITY_STAGES} />
      </section>

      <section className="ab-chapter" aria-label="收录标准与不做事项" data-reveal="">
        <div className="ab-polarity">
          <CropMarks />

          <div className="ab-polarity__pane ab-polarity__pane--in" data-reveal="pane">
            <div className="ab-polarity__head">
              <h2 className="ab-polarity__title">收录标准</h2>
              <span className="ab-polarity__tag">收录门槛</span>
            </div>
            <ol className="ab-polarity__list">
              {INCLUSION_GATES.map((item) => (
                <li key={item.index} className="ab-polarity__row">
                  <span className="ab-polarity__num">{item.index}</span>
                  <div>
                    <h3 className="ab-polarity__item-title">{item.title}</h3>
                    <p className="ab-polarity__item-desc">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div
            className="ab-polarity__pane ab-polarity__pane--out"
            data-reveal="pane"
            style={{ "--stagger": 1 } as CSSProperties}
          >
            <div className="ab-polarity__head">
              <h2 className="ab-polarity__title">这个站不做什么</h2>
              <span className="ab-polarity__tag">边界声明</span>
            </div>
            <ol className="ab-polarity__list">
              {REFUSALS.map((item) => (
                <li key={item.index} className="ab-polarity__row">
                  <span className="ab-polarity__num">{item.index}</span>
                  <div>
                    <h3 className="ab-polarity__item-title">{item.title}</h3>
                    <p className="ab-polarity__item-desc">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="ab-chapter ab-chapter--ruled" aria-labelledby="ab-follow-heading" data-reveal="">
        <div className="ab-close">
          <div>
            <h2 id="ab-follow-heading" className="ab-close__statement">
              保持关注，欢迎反馈。
            </h2>
            <p className="ab-close__sub">
              可以通过 RSS 持续跟进更新，或在 GitHub 提交条目勘误、硬件实测与新专题建议。
            </p>
          </div>

          <ul className="ab-close__list">
            {EXIT_CHANNELS.map((channel, idx) => {
              const Icon = channel.icon;
              const inner = (
                <>
                  <Icon size={15} strokeWidth={1.5} aria-hidden="true" className="ab-close__icon" />
                  <span className="ab-close__name">{channel.name}</span>
                  <span className="ab-close__desc">{channel.desc}</span>
                  <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" className="ab-close__ext" />
                  {channel.kind === "external" ? (
                    <span className="sr-only">（在新标签页打开）</span>
                  ) : channel.kind === "rss" ? (
                    <span className="sr-only">（RSS XML 订阅源）</span>
                  ) : null}
                </>
              );
              return (
                <li
                  key={channel.href}
                  data-reveal="stagger"
                  style={{ "--stagger": idx } as CSSProperties}
                >
                  {channel.kind === "internal" ? (
                    <Link href={asRoute(channel.href)} className="ab-close__link">
                      {inner}
                    </Link>
                  ) : (
                    <a
                      href={channel.href}
                      target={channel.kind === "external" ? "_blank" : undefined}
                      rel={channel.kind === "external" ? "noopener noreferrer" : undefined}
                      className="ab-close__link"
                    >
                      {inner}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}
