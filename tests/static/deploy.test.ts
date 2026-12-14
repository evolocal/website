import { describe, expect, it, vi } from "vitest";

import { triggerStaticDeploy } from "@/modules/admin/deploy";

describe("admin static deploy trigger", () => {
  it("拒绝触发非 main 分支的生产发布且不发出网络请求", async () => {
    const mockFetch = vi.fn();
    const result = await triggerStaticDeploy(
      {
        GITHUB_DEPLOY_TOKEN: "ghp_test",
        GITHUB_DEPLOY_REPO: "evolocal/website",
        GITHUB_DEPLOY_REF: "feat/experiment",
      },
      mockFetch as unknown as typeof fetch,
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain("main");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("成功触发 GitHub workflow_dispatch（HTTP 204）", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const result = await triggerStaticDeploy(
      {
        GITHUB_DEPLOY_TOKEN: "ghp_test",
        GITHUB_DEPLOY_REPO: "evolocal/website",
      },
      mockFetch as unknown as typeof fetch,
    );
    expect(result.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/evolocal/website/actions/workflows/deploy-static.yml/dispatches");
    expect((init as RequestInit).method).toBe("POST");
  });
});
