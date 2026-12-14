import type { Metadata } from "next";

import { MeWorkspace } from "@/components/site/me-workspace";

export const metadata: Metadata = {
  title: "我的空间",
  description: "管理你的 EvoLocal Lab 个人资料与 InferYard 测评提交记录。",
  robots: { index: false, follow: false },
};

export default function MePage() {
  return (
    <section className="page-container py-10 lg:py-14">
      <header className="mb-8 border-b border-rule-strong pb-5">
        <h1 className="text-2xl font-normal tracking-[-0.02em] text-ink lg:text-3xl">
          我的空间与测评提交
        </h1>
      </header>
      <MeWorkspace />
    </section>
  );
}
