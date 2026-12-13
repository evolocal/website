import type { Metadata } from "next";

import { FeedbackFormView } from "@/components/site/feedback-form-view";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "问题反馈",
  description: "向 InferYard 与 Local AI Club 提交 Bug 反馈、功能建议或模型与推理引擎支持需求。",
  alternates: { canonical: "/feedback" },
};

export default function FeedbackPage() {
  return (
    <section className="page-container py-10 lg:py-14">
      <header className="mb-8 border-b border-rule-strong pb-5">
        <h1 className="text-2xl font-normal tracking-[-0.02em] text-ink lg:text-3xl">
          问题反馈与建议
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2">
          提交 InferYard Studio、CLI 或站点相关的问题与建议。反馈仅对你本人与维护者可见，处理进展会同步到「我的空间」。
        </p>
      </header>
      <FeedbackFormView />
    </section>
  );
}
