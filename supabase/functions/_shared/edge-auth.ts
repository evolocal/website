export interface GitHubAuthClient {
  auth: {
    getUser(token: string): PromiseLike<{
      data: {
        user: {
          id: string;
          identities?: Array<{ provider?: string }> | null;
        } | null;
      };
      error: { message: string } | null;
    }>;
  };
}

export type GitHubAuthErrorCode =
  | "missing_bearer_token"
  | "empty_bearer_token"
  | "invalid_or_expired_token"
  | "github_identity_required";

export type GitHubAuthResult =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; error: GitHubAuthErrorCode };

export async function readBoundedBytes(
  req: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const contentLen = req.headers.get("content-length");
  if (contentLen && Number(contentLen) > maxBytes) {
    return null;
  }
  if (!req.body) return new Uint8Array(new ArrayBuffer(0));

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function authenticateGitHubUser(
  req: Request,
  adminClient: GitHubAuthClient,
): Promise<GitHubAuthResult> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (authHeader === "Bearer") {
    return { ok: false, status: 401, error: "empty_bearer_token" };
  }
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "missing_bearer_token" };
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return { ok: false, status: 401, error: "empty_bearer_token" };
  }

  const { data: userData, error: authErr } = await adminClient.auth.getUser(token);
  if (authErr || !userData?.user) {
    return { ok: false, status: 401, error: "invalid_or_expired_token" };
  }
  const user = userData.user;
  const hasGitHubIdentity = Boolean(
    user.identities?.some((identity) => identity.provider === "github"),
  );
  if (!hasGitHubIdentity) {
    return { ok: false, status: 403, error: "github_identity_required" };
  }
  return { ok: true, userId: user.id };
}
