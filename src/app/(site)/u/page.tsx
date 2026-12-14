import type { Metadata } from "next";

import { UserSpaceView } from "@/components/site/user-space-view";

export const metadata: Metadata = {
  title: "用户空间",
  description: "查看 EvoLocal Lab 社区贡献者的公开 InferYard 本地模型实测记录。",
};

export default function UserSpacePage() {
  return (
    <section className="page-container py-10 lg:py-14">
      <UserSpaceView />
    </section>
  );
}
