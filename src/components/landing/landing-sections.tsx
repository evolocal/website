import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import {
  HardwareEffectPlate,
  type PartialFilterSettings,
} from "@/components/landing/hardware-effect-plate";
import { asRoute } from "@/lib/routes";
import { HARDWARE_SPECIMENS, MEMORY_PRINCIPLES } from "@/modules/landing/data";

const PLATE_SETTINGS: {
  light: PartialFilterSettings;
  dark: PartialFilterSettings;
} = {
  light: {
    mask: 22,
    strength: 32,
    size: 0,
    spacing: 0,
    palette: "original",
  },
  dark: {
    mask: 30,
    strength: 34,
    size: 0,
    spacing: 0,
    palette: "original",
  },
};

export function HardwareComparison() {
  return (
    <section className="v-hardware v-container" aria-labelledby="stack-title">
      <div className="v-section-head">
        <h2 id="stack-title">先看内存，再看带宽</h2>
        <label className="v-original">
          <input type="checkbox" />
          显示原图
        </label>
      </div>

      <div className="v-specimens">
        {HARDWARE_SPECIMENS.map((item, index) => (
          <article key={item.id} id={`hw-${item.id}`} className="v-hw-plate">
            <div className="v-hw-caption">
              <span aria-hidden>FIG. {String(index + 1).padStart(2, "0")}</span>
              {item.architecture}
            </div>
            <HardwareEffectPlate
              src={item.imageSrc}
              width={item.imageWidth}
              height={item.imageHeight}
              alt={item.imageAlt}
              objectPosition={item.imagePosition}
              label={item.name}
              lightSettings={PLATE_SETTINGS.light}
              darkSettings={PLATE_SETTINGS.dark}
            />
            <h3>{item.name}</h3>
            <p className="v-hw-summary">{item.summary}</p>
            <dl className="v-hw-specs">
              <div>
                <dt>主要限制</dt>
                <dd>{item.bottleneck}</dd>
              </div>
              <div>
                <dt>常用技术</dt>
                <dd>{item.backends}</dd>
              </div>
            </dl>
            <Link href={asRoute(item.directoryHref)} className="v-text-link">
              {item.directoryLabel} <ArrowRight aria-hidden />
            </Link>
          </article>
        ))}
      </div>

      <div className="v-guide">
        <div>
          <h3>选型前的三个问题</h3>
          <Link href="/blog/local-ai-hardware-math" className="v-text-link">
            从 Hugging Face 算清显存与带宽 <ArrowUpRight aria-hidden />
          </Link>
        </div>
        <div>
          {MEMORY_PRINCIPLES.map(({ title, detail }) => (
            <details key={title}>
              <summary>{title}</summary>
              <p>{detail}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
