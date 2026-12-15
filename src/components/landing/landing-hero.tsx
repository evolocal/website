import { ArrowRight, ChartNoAxesColumn } from "lucide-react";
import Link from "next/link";

import { VantageCloud } from "@/components/landing/vantage-cloud";
import { SITE } from "@/lib/site";

export function LandingHero() {
  return (
    <section className="v-hero" aria-labelledby="hero-title">
      <div className="v-container v-hero__grid">
        <div className="v-hero__copy">
          <h1 id="hero-title">
            把 <span>AI</span> 跑在
            <br />
            自己的设备上
          </h1>
          <p className="v-hero__lead">{SITE.description}</p>
          <div className="v-hero__actions">
            <Link href="/directory" className="v-btn">
              探索工具目录 <ArrowRight aria-hidden />
            </Link>
            <Link href="/benchmarks" className="v-btn v-btn--line">
              <ChartNoAxesColumn aria-hidden /> 实测榜单
            </Link>
          </div>
        </div>
        <VantageCloud />
      </div>
    </section>
  );
}
