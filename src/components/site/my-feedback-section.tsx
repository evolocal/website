"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { asRoute } from "@/lib/routes";
import {
  closeMyFeedbackTicket,
  deleteMyFeedbackTicket,
} from "@/modules/community/feedback-client-api";
import {
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_SOURCE_LABEL,
  FEEDBACK_STATUS_LABEL,
  type FeedbackStatus,
  type MyFeedbackTicket,
} from "@/modules/community/feedback-contracts";

function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

function statusClass(status: FeedbackStatus): string {
  switch (status) {
    case "open":
      return "text-amber";
    case "investigating":
      return "text-seal";
    case "resolved":
      return "text-ink";
    case "closed":
      return "text-ink-3";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function parseHashTicketId(hash: string): number | null {
  const match = /^#feedback-(\d+)$/.exec(hash.trim());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function FeedbackTicketRow({
  item,
  highlighted,
  onUpdated,
  onDeleted,
}: {
  item: MyFeedbackTicket;
  highlighted: boolean;
  onUpdated: (next: MyFeedbackTicket) => void;
  onDeleted: () => void;
}) {
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const metaParts = [
    item.app_version && `版本 ${item.app_version}`,
    item.os_platform,
    item.hardware_label || item.hardware_class,
  ].filter(Boolean);

  const hasDiagnostics = item.diagnostics !== null && Object.keys(item.diagnostics).length > 0;

  const handleClose = async () => {
    setClosing(true);
    setErrMsg(null);
    setNotice(null);
    try {
      await closeMyFeedbackTicket(item.id);
      onUpdated({ ...item, status: "closed" });
      setConfirmClose(false);
      setNotice("已关闭该反馈。");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "关闭反馈失败");
    } finally {
      setClosing(false);
    }
  };

  return (
    <article
      id={`feedback-${item.id}`}
      className={`scroll-mt-24 border-t border-rule py-5 ${
        highlighted ? "border-l-2 border-l-seal pl-4" : ""
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-ink-3">#{item.id}</span>
          <h3 className="text-base font-semibold text-ink">{item.title}</h3>
          <span className="border border-rule px-1.5 py-0.5 font-mono text-xs text-ink-2">
            {FEEDBACK_CATEGORY_LABEL[item.category]}
          </span>
          <span className="border border-rule px-1.5 py-0.5 font-mono text-xs text-ink-3">
            {FEEDBACK_SOURCE_LABEL[item.source]}
          </span>
          {item.error_code && (
            <span className="border border-amber px-1.5 py-0.5 font-mono text-xs text-amber">
              {item.error_code}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className={statusClass(item.status)}>{FEEDBACK_STATUS_LABEL[item.status]}</span>
          <span className="text-ink-3">{formatDate(item.created_at)}</span>
        </div>
      </div>

      {metaParts.length > 0 && (
        <p className="mt-2 font-mono text-xs text-ink-3">{metaParts.join(" · ")}</p>
      )}

      {item.description && (
        <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-ink-2">
          {item.description}
        </p>
      )}

      {hasDiagnostics && (
        <details className="mt-3">
          <summary className="cursor-pointer font-mono text-xs text-ink-3 transition-colors hover:text-ink">
            查看附带的诊断信息
          </summary>
          <pre className="mt-2 max-h-72 overflow-auto border border-rule p-3 font-mono text-xs leading-5 text-ink-2">
            {JSON.stringify(item.diagnostics, null, 2)}
          </pre>
        </details>
      )}

      {item.admin_reply && (
        <div className="mt-4 border border-rule border-l-2 border-l-seal p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-xs">
            <span className="text-seal">管理员回复</span>
            <span className="text-ink-3">
              {item.admin_replied_by ? `@${item.admin_replied_by}` : "维护者"}
              {item.admin_replied_at ? ` · ${formatDate(item.admin_replied_at)}` : ""}
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-ink">
            {item.admin_reply}
          </p>
        </div>
      )}

      {item.github_issue_url && (
        <div className="mt-3">
          <a
            href={item.github_issue_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 border border-seal px-2.5 py-1 font-mono text-xs text-seal no-underline transition-colors hover:bg-seal-tint"
          >
            <span>
              GitHub Issue:{" "}
              {item.github_issue_repo && item.github_issue_number
                ? `${item.github_issue_repo}#${item.github_issue_number}`
                : item.github_issue_url}
            </span>
            <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
            <span className="sr-only">（在新标签页打开）</span>
          </a>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-start gap-2">
        {item.status !== "closed" && !confirmClose && (
          <Button variant="outline" size="sm" onClick={() => setConfirmClose(true)}>
            关闭反馈
          </Button>
        )}
        {item.status !== "closed" && confirmClose && (
          <div className="flex flex-wrap items-center gap-2 border border-rule-strong px-3 py-2">
            <span className="text-xs text-ink-2">确认将这条反馈标记为已关闭？</span>
            <Button variant="solid" size="sm" disabled={closing} onClick={() => void handleClose()}>
              {closing ? "处理中..." : "确认关闭"}
            </Button>
            <Button variant="outline" size="sm" disabled={closing} onClick={() => setConfirmClose(false)}>
              取消
            </Button>
          </div>
        )}

        <InlineConfirmButton
          label="删除"
          warning="删除后，这条反馈与附带的诊断数据将永久移除，无法恢复。"
          onConfirm={async () => {
            await deleteMyFeedbackTicket(item.id);
            onDeleted();
          }}
        />
      </div>

      {notice && <p className="mt-2 font-mono text-xs text-seal">{notice}</p>}
      {errMsg && (
        <p role="alert" className="mt-2 font-mono text-xs text-red">
          {errMsg}
        </p>
      )}
    </article>
  );
}

export function MyFeedbackSection({
  tickets,
  loadError,
  onUpdated,
  onDeleted,
}: {
  tickets: MyFeedbackTicket[];
  loadError: string | null;
  onUpdated: (next: MyFeedbackTicket) => void;
  onDeleted: (id: number) => void;
}) {
  const [highlightedId, setHighlightedId] = useState<number | null>(null);

  useEffect(() => {
    const syncHash = () => {
      const targetId = parseHashTicketId(window.location.hash);
      setHighlightedId(targetId);
      if (targetId !== null) {
        const el = document.getElementById(`feedback-${targetId}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [tickets.length]);

  return (
    <section id="feedback" aria-labelledby="my-feedback-heading" className="scroll-mt-24">
      <div className="flex items-baseline justify-between border-b border-rule-strong pb-3">
        <h2 id="my-feedback-heading" aria-live="polite" className="text-lg font-semibold text-ink">
          我的反馈 ({tickets.length})
        </h2>
        <Link
          href={asRoute("/feedback")}
          className="font-mono text-xs text-seal no-underline hover:underline"
        >
          提交新反馈 →
        </Link>
      </div>

      {loadError ? (
        <div role="alert" className="mt-4 border border-red bg-red-tint p-4 text-sm text-red">
          加载反馈列表失败：{loadError}
        </div>
      ) : tickets.length === 0 ? (
        <div className="border-b border-rule py-10 text-sm text-ink-2">
          暂无反馈记录。你可以在 InferYard Studio、CLI 中直接提交故障报告，或前往{" "}
          <Link href={asRoute("/feedback")} className="text-seal underline underline-offset-4">
            问题反馈页
          </Link>{" "}
          提交建议。
        </div>
      ) : (
        <div className="border-b border-rule">
          {tickets.map((item) => (
            <FeedbackTicketRow
              key={item.id}
              item={item}
              highlighted={highlightedId === item.id}
              onUpdated={onUpdated}
              onDeleted={() => onDeleted(item.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
