"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAdminSession } from "@/components/admin/admin-gate";
import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/forms";
import {
  ListEmptyState,
  ListErrorStrip,
  OfflineNotice,
} from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import { scrollToListTop } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  addAdminApi,
  fetchAdmins,
  fetchIngestRuns,
  toggleAdminApi,
  triggerDeployApi,
  triggerIngestApi,
} from "@/modules/admin/client-api";
import type { AdminGithubAccountRow, AdminIngestRunRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { ALLOWED_PAGE_SIZES } from "@/modules/content/contracts";
import { totalPages } from "@/modules/content/filters";

import {
  buildAdminListUrl,
  errorMessageOf,
  errorToActionState,
  formatDateTime,
  formatDurationSeconds,
  okActionState,
  parseAdminPage,
  parseAdminPageSize,
} from "./admin-view-helpers";
import { ExpandableErrorCell } from "./expandable-error-cell";

export function RunsView() {
  const { admin } = useAdminSession();
  const router = useRouter();
  const searchParams = useSearchParams();

  const page = parseAdminPage(searchParams.get("page"));
  const pageSize = parseAdminPageSize(searchParams.get("pageSize"));

  const [runs, setRuns] = useState<AdminIngestRunRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedPage, setResolvedPage] = useState(page);
  const [hasLoadedRuns, setHasLoadedRuns] = useState(false);
  const [fetchedRunsKey, setFetchedRunsKey] = useState<string | null>(null);
  const [runsLoadError, setRunsLoadError] = useState<{ key: string; message: string } | null>(null);
  const [runsReloadTick, setRunsReloadTick] = useState(0);

  const [admins, setAdmins] = useState<AdminGithubAccountRow[]>([]);
  const [adminsError, setAdminsError] = useState<string | null>(null);
  const [adminsReloadTick, setAdminsReloadTick] = useState(0);

  const [actionState, setActionState] = useState<ActionState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newLogin, setNewLogin] = useState("");
  const [newNote, setNewNote] = useState("");

  const runsSeqRef = useRef(0);
  const adminsSeqRef = useRef(0);
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const runsKey = JSON.stringify({ page, pageSize, runsReloadTick });
  const isRunsPending = fetchedRunsKey !== runsKey;
  const initialLoading = !hasLoadedRuns && isRunsPending;
  const refreshing = hasLoadedRuns && isRunsPending;
  const activeRunsError =
    runsLoadError && runsLoadError.key === runsKey ? runsLoadError.message : null;

  const navigate = (overrides: Record<string, string | number | undefined>) => {
    const url = buildAdminListUrl("/admin/runs", {
      page: 1,
      pageSize,
      ...overrides,
    });
    router.push(asRoute(url));
  };

  useEffect(() => {
    const seq = ++runsSeqRef.current;
    void fetchIngestRuns({ page, pageSize })
      .then((res) => {
        if (runsSeqRef.current !== seq) return;
        setRuns(res.items);
        setTotal(res.total);
        setResolvedPage(res.page);
        setHasLoadedRuns(true);
        setRunsLoadError(null);
        setFetchedRunsKey(runsKey);
        if (res.page !== page) {
          const syncedUrl = buildAdminListUrl("/admin/runs", {
            page: res.page,
            pageSize,
          });
          router.replace(asRoute(syncedUrl), { scroll: false });
        }
      })
      .catch((err) => {
        if (runsSeqRef.current !== seq) return;
        setRunsLoadError({ key: runsKey, message: errorMessageOf(err, "加载抓取记录失败") });
        setFetchedRunsKey(runsKey);
      });
  }, [page, pageSize, runsReloadTick, runsKey, router]);

  useEffect(() => {
    const seq = ++adminsSeqRef.current;
    void fetchAdmins()
      .then((res) => {
        if (adminsSeqRef.current !== seq) return;
        setAdmins(res.items);
        setAdminsError(null);
      })
      .catch((err) => {
        if (adminsSeqRef.current !== seq) return;
        setAdminsError(errorMessageOf(err, "加载管理员白名单失败"));
      });
  }, [adminsReloadTick]);

  const reloadRuns = () => {
    setRunsReloadTick((n) => n + 1);
  };

  const reloadAdmins = () => {
    setAdminsReloadTick((n) => n + 1);
  };

  const handleTrigger = async (kind: "ingest" | "deploy") => {
    setBusy(kind);
    setActionState(null);
    try {
      const res = kind === "ingest" ? await triggerIngestApi(false) : await triggerDeployApi();
      setActionState(okActionState(res.message));
      reloadRuns();
    } catch (err) {
      setActionState(errorToActionState(err));
    } finally {
      setBusy(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLogin.trim()) return;
    setBusy("add-admin");
    setActionState(null);
    try {
      const res = await addAdminApi({ githubLogin: newLogin.trim(), note: newNote.trim() });
      setNewLogin("");
      setNewNote("");
      setActionState(okActionState(res.message));
      reloadAdmins();
    } catch (err) {
      setActionState(errorToActionState(err));
    } finally {
      setBusy(null);
    }
  };

  const handleToggleAdmin = async (row: AdminGithubAccountRow) => {
    setBusy(`toggle-${row.id}`);
    setActionState(null);
    try {
      await toggleAdminApi(row.id, !row.enabled);
      reloadAdmins();
    } catch (err) {
      setActionState(errorToActionState(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-12">
      <section ref={listTopRef} className="space-y-6">
        <PageTitle
          title="抓取记录"
          note={
            hasLoadedRuns
              ? `展示内容抓取与 AI 初审运行结果（共 ${total} 次）`
              : "展示内容抓取与 AI 初审运行结果"
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="max-sm:min-h-11"
                disabled={busy !== null}
                onClick={async () => {
                  await handleTrigger("ingest");
                }}
              >
                {busy === "ingest" ? "触发中..." : "立即抓取"}
              </Button>
              <Button
                variant="solid"
                size="sm"
                className="max-sm:min-h-11"
                disabled={busy !== null}
                onClick={async () => {
                  await handleTrigger("deploy");
                }}
              >
                {busy === "deploy" ? "触发中..." : "发布到线上"}
              </Button>
            </div>
          }
        />

        <OfflineNotice locale="zh" />

        {activeRunsError && (
          <ListErrorStrip message={activeRunsError} onRetry={reloadRuns} locale="zh" />
        )}

        <FormStatus state={actionState} />

        {initialLoading ? (
          <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载抓取记录...</div>
        ) : runs.length === 0 ? (
          !activeRunsError && (
            <ListEmptyState kind="empty" message="暂无抓取记录。" locale="zh" />
          )
        ) : (
          <div
            aria-busy={refreshing || undefined}
            className={cn("transition-opacity", refreshing && "pointer-events-none opacity-60")}
          >
            <ScrollArea axis="x" stickyHorizontal>
              <table className="w-full border-collapse border-t border-b border-ink text-start text-sm">
                <thead>
                  <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                    <th className="py-3 pe-4">ID / 时间</th>
                    <th className="py-3 pe-4">触发</th>
                    <th className="py-3 pe-4">状态</th>
                    <th className="py-3 pe-4 text-end">耗时</th>
                    <th className="py-3 pe-4 text-end">来源</th>
                    <th className="py-3 pe-4 text-end">抓回 / 新增</th>
                    <th className="py-3 pe-4 text-end">待审</th>
                    <th className="py-3 pe-4 text-end">自动通过</th>
                    <th className="py-3 pe-4 text-end">拒绝</th>
                    <th className="py-3 ps-4">异常</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule font-mono text-xs">
                  {runs.map((run) => {
                    const s = run.stats ?? {};
                    return (
                      <tr key={run.id}>
                        <td className="py-3 pe-4 whitespace-nowrap text-ink tabular-nums">
                          #{run.id} · {formatDateTime(run.started_at)}
                        </td>
                        <td className="py-3 pe-4 text-ink-2">{run.trigger}</td>
                        <td className="py-3 pe-4 whitespace-nowrap">
                          <span
                            className={
                              run.status === "ok"
                                ? "text-seal"
                                : run.status === "error"
                                  ? "text-red"
                                  : "text-amber"
                            }
                          >
                            {run.status}
                          </span>
                        </td>
                        <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-3 tabular-nums">
                          {formatDurationSeconds(run.started_at, run.finished_at)}
                        </td>
                        <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-2 tabular-nums">
                          {String(s.sourcesOk ?? "—")}/{String(s.sourceCount ?? "—")}
                        </td>
                        <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-2 tabular-nums">
                          {String(s.fetched ?? 0)} / {String(s.inserted ?? 0)}
                        </td>
                        <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-2 tabular-nums">
                          {String(s.pending ?? 0)}
                        </td>
                        <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-2 tabular-nums">
                          {String(s.autoApproved ?? 0)}
                        </td>
                        <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-2 tabular-nums">
                          {String(s.rejected ?? 0)}
                        </td>
                        <td className="py-3 ps-4 align-top">
                          <ExpandableErrorCell
                            text={run.error}
                            label={`抓取记录 #${run.id} 异常详情`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollArea>
          </div>
        )}

        <Pagination
          locale="zh"
          label="抓取记录分页"
          total={total}
          page={resolvedPage}
          pageSize={pageSize}
          totalPages={totalPages(total, pageSize)}
          pageSizeOptions={ALLOWED_PAGE_SIZES}
          onPageChange={(nextPage) => {
            scrollToListTop(listTopRef.current);
            navigate({ page: nextPage });
          }}
          onPageSizeChange={(nextSize) => {
            scrollToListTop(listTopRef.current);
            navigate({ pageSize: nextSize, page: 1 });
          }}
          ready={!initialLoading}
          busy={refreshing}
        />
      </section>

      <section className="space-y-5 border-t border-rule-strong pt-8">
        <div>
          <h2 className="font-display text-xl">管理员白名单（GitHub）</h2>
          <p className="mt-1 text-sm text-ink-2">
            以不可变的 GitHub 数字 ID 绑定后台访问权限；添加用户名时自动向 GitHub 解析对应数字 ID。
          </p>
        </div>

        {adminsError && (
          <ListErrorStrip message={adminsError} onRetry={reloadAdmins} locale="zh" />
        )}

        <form
          onSubmit={async (e) => {
            await handleAddAdmin(e);
          }}
          className="flex flex-wrap items-center gap-rel-tight"
        >
          <Input
            controlSize="sm"
            value={newLogin}
            onChange={(e) => setNewLogin(e.target.value)}
            placeholder="GitHub 用户名（如 octocat）"
            className="w-56 font-mono text-xs"
            required
          />
          <Input
            controlSize="sm"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="备注（可选）"
            maxLength={280}
            className="w-56 text-xs"
          />
          <Button
            type="submit"
            variant="solid"
            size="sm"
            className="h-9 max-sm:min-h-11"
            disabled={busy !== null}
          >
            {busy === "add-admin" ? "解析并添加..." : "添加管理员"}
          </Button>
        </form>

        <ScrollArea axis="x">
          <table className="w-full border-collapse border-t border-b border-ink text-start text-sm">
            <thead>
              <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                <th className="py-inset-row-y pe-4">GitHub 账号</th>
                <th className="py-inset-row-y pe-4 text-end">GitHub ID</th>
                <th className="py-inset-row-y ps-4 pe-4">备注</th>
                <th className="py-inset-row-y pe-4">状态</th>
                <th className="py-inset-row-y text-end">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule font-mono text-xs">
              {admins.map((row) => {
                const isSelf = row.github_id === admin.githubId;
                return (
                  <tr key={row.id}>
                    <td className="py-inset-row-y pe-4 text-ink">
                      @{row.github_login}
                      {isSelf && <span className="ms-2 text-seal">（当前账号）</span>}
                    </td>
                    <td className="py-inset-row-y pe-4 text-end text-ink-2 tabular-nums">{row.github_id}</td>
                    <td className="py-inset-row-y ps-4 pe-4 font-sans text-ink-2">{row.note || "—"}</td>
                    <td className="py-inset-row-y pe-4">
                      <span className={row.enabled ? "text-seal" : "text-ink-3"}>
                        {row.enabled ? "已启用" : "已停用"}
                      </span>
                    </td>
                    <td className="py-inset-row-y text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-11"
                        disabled={busy !== null || (isSelf && row.enabled)}
                        onClick={async () => {
                          await handleToggleAdmin(row);
                        }}
                      >
                        {row.enabled ? "停用" : "启用"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollArea>
      </section>
    </div>
  );
}
