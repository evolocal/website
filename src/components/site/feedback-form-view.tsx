"use client";

import Link from "next/link";
import { ArrowUpRight, CheckCircle2, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/forms";
import { asRoute } from "@/lib/routes";
import { SITE } from "@/lib/site";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { getBrowserSession, signInWithGitHub } from "@/modules/community/client-api";
import { submitFeedbackTicket } from "@/modules/community/feedback-client-api";
import {
  FEEDBACK_APP_VERSION_MAX_LEN,
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_ERROR_CODE_MAX_LEN,
  FEEDBACK_HARDWARE_LABEL_MAX_LEN,
  FEEDBACK_OS_PLATFORM_MAX_LEN,
  FEEDBACK_STATUS_LABEL,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  FEEDBACK_TITLE_MAX_LEN,
  codePointLength,
  sanitizeMultilineText,
  sanitizeSingleLineText,
  type FeedbackCategory,
  type FeedbackSubmitResult,
} from "@/modules/community/feedback-contracts";

function descriptionPlaceholder(category: FeedbackCategory): string {
  switch (category) {
    case "bug":
      return "建议写明复现步骤、预期行为、实际现象，以及触发前后的操作。";
    case "feature":
      return "描述希望解决的问题、目标场景与期望交互。";
    case "model_request":
      return "注明模型或推理引擎名称、量化格式、硬件环境与想跑的评测套件。";
    case "other":
      return "补充问题背景、相关链接或条目名称。";
    default: {
      const _exhaustive: never = category;
      return _exhaustive;
    }
  }
}

export function FeedbackFormView() {
  const configured = isSupabaseBrowserConfigured();
  const [checkingAuth, setCheckingAuth] = useState(configured);
  const [signedIn, setSignedIn] = useState(false);

  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [appVersion, setAppVersion] = useState("");
  const [osPlatform, setOsPlatform] = useState("");
  const [hardwareLabel, setHardwareLabel] = useState("");
  const [showEnv, setShowEnv] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    result: FeedbackSubmitResult;
    title: string;
    category: FeedbackCategory;
  } | null>(null);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void getBrowserSession()
      .then((session) => {
        if (!cancelled) setSignedIn(Boolean(session));
      })
      .catch(() => {
        if (!cancelled) setSignedIn(false);
      })
      .finally(() => {
        if (!cancelled) setCheckingAuth(false);
      });
    return () => {
      cancelled = true;
    };
  }, [configured]);

  if (!configured) {
    return (
      <div className="border border-rule-strong p-6">
        <p className="text-sm text-ink-2">
          当前环境未配置 Supabase 连接，暂无法在线提交反馈。你也可以直接通过 GitHub Issues 提交。
        </p>
        <div className="mt-5">
          <ButtonAnchor href={SITE.issuesUrl} variant="outline" size="md">
            前往 GitHub Issues
            <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </ButtonAnchor>
        </div>
      </div>
    );
  }

  if (checkingAuth) {
    return (
      <div className="border border-rule p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">正在核对登录状态...</p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="max-w-2xl border border-rule-strong p-6 sm:p-8">
        <h2 className="text-lg font-semibold text-ink">登录 GitHub 账号后提交反馈</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          与 InferYard Studio / CLI 共用同一套 GitHub 登录态。提交后可在「我的空间」实时查看排查状态、管理员回复与关联的 GitHub Issue。
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            variant="solid"
            size="md"
            onClick={() => void signInWithGitHub("/feedback")}
          >
            使用 GitHub 登录
          </Button>
          <ButtonAnchor href={SITE.issuesUrl} variant="outline" size="md">
            前往 GitHub Issues
            <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </ButtonAnchor>
        </div>
      </div>
    );
  }

  if (receipt) {
    const targetPath = `/me#feedback-${receipt.result.ticket_id}`;
    return (
      <div className="max-w-2xl border border-ink p-6 sm:p-8">
        <div className="flex items-center gap-2 font-mono text-xs tracking-[0.08em] text-seal uppercase">
          <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>已收到反馈 · #{receipt.result.ticket_id}</span>
        </div>
        <h2 className="mt-3 text-lg font-semibold text-ink">{receipt.title}</h2>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-b border-rule py-3 font-mono text-xs sm:grid-cols-3">
          <div>
            <dt className="text-ink-3">编号</dt>
            <dd className="mt-1 text-ink">#{receipt.result.ticket_id}</dd>
          </div>
          <div>
            <dt className="text-ink-3">分类</dt>
            <dd className="mt-1 text-ink">{FEEDBACK_CATEGORY_LABEL[receipt.category]}</dd>
          </div>
          <div>
            <dt className="text-ink-3">当前状态</dt>
            <dd className="mt-1 text-amber">{FEEDBACK_STATUS_LABEL[receipt.result.status]}</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-ink-2">
          后续状态变更、管理员回复与关联的 GitHub Issue 都会同步显示在你的个人空间里。
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <ButtonLink href={asRoute(targetPath)} variant="solid" size="md">
            在「我的空间」查看进度
          </ButtonLink>
          <Button
            variant="outline"
            size="md"
            onClick={() => {
              setReceipt(null);
              setTitle("");
              setDescription("");
              setErrorCode("");
              setError(null);
            }}
          >
            继续提交另一条
          </Button>
        </div>
      </div>
    );
  }

  const trimmedTitle = sanitizeSingleLineText(title);
  const titleLen = codePointLength(title);
  const descriptionLen = codePointLength(description);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedTitle) {
      setError("请填写反馈标题。");
      return;
    }
    if (codePointLength(trimmedTitle) > FEEDBACK_TITLE_MAX_LEN) {
      setError(`标题不能超过 ${FEEDBACK_TITLE_MAX_LEN} 字。`);
      return;
    }
    if (codePointLength(sanitizeMultilineText(description)) > FEEDBACK_DESCRIPTION_MAX_LEN) {
      setError(`详细说明不能超过 ${FEEDBACK_DESCRIPTION_MAX_LEN} 字。`);
      return;
    }
    if (codePointLength(sanitizeSingleLineText(errorCode)) > FEEDBACK_ERROR_CODE_MAX_LEN) {
      setError(`错误码不能超过 ${FEEDBACK_ERROR_CODE_MAX_LEN} 字。`);
      return;
    }
    if (codePointLength(sanitizeSingleLineText(appVersion)) > FEEDBACK_APP_VERSION_MAX_LEN) {
      setError(`客户端 / CLI 版本不能超过 ${FEEDBACK_APP_VERSION_MAX_LEN} 字。`);
      return;
    }
    if (codePointLength(sanitizeSingleLineText(osPlatform)) > FEEDBACK_OS_PLATFORM_MAX_LEN) {
      setError(`操作系统不能超过 ${FEEDBACK_OS_PLATFORM_MAX_LEN} 字。`);
      return;
    }
    if (codePointLength(sanitizeSingleLineText(hardwareLabel)) > FEEDBACK_HARDWARE_LABEL_MAX_LEN) {
      setError(`硬件配置不能超过 ${FEEDBACK_HARDWARE_LABEL_MAX_LEN} 字。`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await submitFeedbackTicket({
        schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
        source: "web",
        category,
        title: trimmedTitle,
        description,
        error_code: errorCode,
        app_version: appVersion,
        os_platform: osPlatform,
        hardware_label: hardwareLabel,
        hardware_class: "",
        diagnostics: null,
      });
      setReceipt({ result, title: trimmedTitle, category });
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交反馈失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule pb-3">
        <p className="text-sm text-ink-2">
          已使用 GitHub 账号登录，反馈将关联到你的个人空间。
        </p>
        <Link
          href={asRoute("/me#feedback")}
          className="font-mono text-xs text-seal no-underline hover:underline"
        >
          查看我的反馈 →
        </Link>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6" noValidate>
        <fieldset>
          <legend className="block text-sm leading-6 font-medium text-ink">反馈分类</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {FEEDBACK_CATEGORIES.map((item) => {
              const active = category === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(item)}
                  className={`cursor-pointer border px-3 py-2 font-mono text-xs tracking-[0.06em] transition-colors ${
                    active
                      ? "border-ink bg-ink text-paper"
                      : "border-rule-strong bg-transparent text-ink-2 hover:border-ink hover:text-ink"
                  }`}
                >
                  {FEEDBACK_CATEGORY_LABEL[item]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <Field
          htmlFor="feedback-title"
          label={
            <span className="flex items-baseline justify-between gap-2">
              <span>标题（必填）</span>
              <span
                className={`font-mono text-xs ${
                  titleLen > FEEDBACK_TITLE_MAX_LEN ? "text-red" : "text-ink-3"
                }`}
              >
                {titleLen} / {FEEDBACK_TITLE_MAX_LEN}
              </span>
            </span>
          }
        >
          <Input
            id="feedback-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="用一句话概括问题或建议，例如：Studio 拉取 Qwen3 GGUF 时提示连接超时"
            className="mt-1.5"
          />
        </Field>

        <Field
          htmlFor="feedback-description"
          label={
            <span className="flex items-baseline justify-between gap-2">
              <span>详细说明（可选）</span>
              <span
                className={`font-mono text-xs ${
                  descriptionLen > FEEDBACK_DESCRIPTION_MAX_LEN ? "text-red" : "text-ink-3"
                }`}
              >
                {descriptionLen} / {FEEDBACK_DESCRIPTION_MAX_LEN}
              </span>
            </span>
          }
        >
          <Textarea
            id="feedback-description"
            rows={6}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={descriptionPlaceholder(category)}
            className="mt-1.5"
          />
        </Field>

        <div className="border-t border-rule pt-4">
          <button
            type="button"
            aria-expanded={showEnv}
            onClick={() => setShowEnv((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-xs tracking-[0.06em] text-ink-2 transition-colors hover:text-ink"
          >
            <ChevronDown
              size={14}
              strokeWidth={1.5}
              aria-hidden="true"
              className={`transition-transform duration-150 ${showEnv ? "rotate-180" : ""}`}
            />
            补充版本与硬件信息（可选）
          </button>

          {showEnv && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field htmlFor="feedback-error-code" label="错误码">
                <Input
                  id="feedback-error-code"
                  value={errorCode}
                  onChange={(e) => setErrorCode(e.target.value)}
                  placeholder="例如：ERR_ENGINE_START_FAILED"
                  className="mt-1.5 font-mono text-xs"
                />
              </Field>
              <Field htmlFor="feedback-app-version" label="客户端 / CLI 版本">
                <Input
                  id="feedback-app-version"
                  value={appVersion}
                  onChange={(e) => setAppVersion(e.target.value)}
                  placeholder="例如：inferyard 0.4.2"
                  className="mt-1.5 font-mono text-xs"
                />
              </Field>
              <Field htmlFor="feedback-os" label="操作系统">
                <Input
                  id="feedback-os"
                  value={osPlatform}
                  onChange={(e) => setOsPlatform(e.target.value)}
                  placeholder="例如：macOS 15.3 / Windows 11 / Ubuntu 24.04"
                  className="mt-1.5 text-sm"
                />
              </Field>
              <Field htmlFor="feedback-hardware" label="硬件配置">
                <Input
                  id="feedback-hardware"
                  value={hardwareLabel}
                  onChange={(e) => setHardwareLabel(e.target.value)}
                  placeholder="例如：Apple M4 Max 64GB / RTX 4090 24GB"
                  className="mt-1.5 text-sm"
                />
              </Field>
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="border border-red bg-red-tint px-4 py-3 text-sm text-red">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-5">
          <Button type="submit" variant="solid" size="md" disabled={submitting || !trimmedTitle}>
            {submitting ? "提交中..." : "提交反馈"}
          </Button>
          <ButtonAnchor href={SITE.issuesUrl} variant="ghost" size="md">
            改用 GitHub Issues
            <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </ButtonAnchor>
        </div>
      </form>
    </div>
  );
}
