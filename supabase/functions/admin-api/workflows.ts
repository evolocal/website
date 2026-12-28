export interface WorkflowTriggerResult {
  ok: boolean;
  message: string;
}

interface WorkflowNamesEnv {
  GITHUB_DEPLOY_WORKFLOW?: string;
  GITHUB_INGEST_WORKFLOW?: string;
}

interface WorkflowEnv extends WorkflowNamesEnv {
  GITHUB_DEPLOY_TOKEN?: string;
  GITHUB_DEPLOY_REPO?: string;
  GITHUB_DEPLOY_REF?: string;
}

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PRODUCTION_REF = "main";

export function isWorkflowDispatchConfigured(env: WorkflowEnv): boolean {
  const token = env.GITHUB_DEPLOY_TOKEN?.trim();
  const repo = env.GITHUB_DEPLOY_REPO?.trim();
  const ref = env.GITHUB_DEPLOY_REF?.trim() || PRODUCTION_REF;
  return Boolean(token && repo && REPO_PATTERN.test(repo) && ref === PRODUCTION_REF);
}

export async function triggerGitHubWorkflow(
  kind: "deploy" | "ingest",
  env: WorkflowEnv,
  options?: { forceDeploy?: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<WorkflowTriggerResult> {
  const configuredRef = env.GITHUB_DEPLOY_REF?.trim();
  if (configuredRef && configuredRef !== PRODUCTION_REF) {
    return {
      ok: false,
      message: `生产工作流仅允许触发 ${PRODUCTION_REF} 分支，当前 GITHUB_DEPLOY_REF 为 "${configuredRef}"。`,
    };
  }

  const token = env.GITHUB_DEPLOY_TOKEN?.trim();
  const repo = env.GITHUB_DEPLOY_REPO?.trim();
  if (!token || !repo || !REPO_PATTERN.test(repo)) {
    return {
      ok: false,
      message:
        "未配置发布凭据。请在 Supabase Edge Function Secrets 中设置 GITHUB_DEPLOY_TOKEN 与 GITHUB_DEPLOY_REPO（格式 owner/repo）。",
    };
  }

  const workflow =
    kind === "deploy"
      ? env.GITHUB_DEPLOY_WORKFLOW?.trim() || "deploy-static.yml"
      : env.GITHUB_INGEST_WORKFLOW?.trim() || "ingest-and-deploy.yml";

  const endpoint = `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`;
  const body =
    kind === "ingest"
      ? { ref: PRODUCTION_REF, inputs: { force_deploy: options?.forceDeploy ? "true" : "false" } }
      : { ref: PRODUCTION_REF };

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    if (response.status === 204 || response.ok) {
      const label = kind === "deploy" ? "静态发布任务" : "抓取与审稿任务";
      return {
        ok: true,
        message: `已触发 ${repo} 的${label}（${workflow} @ ${PRODUCTION_REF}），通常 1～3 分钟内生效。`,
      };
    }

    const detail = await response.text().catch(() => "");
    return {
      ok: false,
      message: `触发工作流失败（GitHub HTTP ${response.status}）${detail ? `：${detail.slice(0, 140)}` : ""}`,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      message: `请求 GitHub Actions 接口失败：${reason}`,
    };
  }
}
