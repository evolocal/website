import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import type { FeedbackCategory } from "@/modules/community/feedback-contracts";

export interface CommunityFeedbackMessages {
  page: {
    metaTitle: string;
    metaDescription: string;
    heading: string;
    subtitle: string;
  };
  api: {
    supabaseNotConfigured: string;
    supabaseUrlNotConfigured: string;
    signInWithGitHubRequired: string;
    networkRequestFailed: (detail: string) => string;
    feedbackServiceUnavailable: string;
    invalidSubmitResponse: string;
    invalidTicketsResponse: string;
    closeTicketFailed: string;
    deleteTicketFailed: string;
    deleteTicketNotFound: string;
    sessionExpired: string;
    githubIdentityRequired: string;
    accountBlocked: string;
    payloadTooLarge: string;
    tooManyScreenshots: (max: number) => string;
    emptyScreenshot: string;
    invalidScreenshotType: string;
    screenshotTooLarge: (maxMiB: number) => string;
    invalidMultipartPayload: string;
    screenshotUploadFailed: string;
    screenshotUploadIncomplete: string;
    attachmentCleanupFailed: string;
    attachmentUrlsFailed: string;
    rateLimitExceeded: (limit: number) => string;
    invalidPayload: string;
    submitFailedWithCode: (code: string) => string;
    submitFailedWithStatus: (status: number) => string;
  };
  form: {
    descriptionPlaceholders: Record<FeedbackCategory, string>;
    notConfiguredDesc: string;
    goToGitHubIssues: string;
    checkingAuth: string;
    signInHeading: string;
    signInDesc: string;
    signInButton: string;
    receiptBadge: (id: number) => string;
    receiptIdLabel: string;
    receiptCategoryLabel: string;
    receiptStatusLabel: string;
    receiptAttachmentsLabel: string;
    receiptAttachmentsValue: (count: number) => string;
    receiptDesc: string;
    viewInMySpace: string;
    submitAnother: string;
    validation: {
      titleRequired: string;
      titleTooLong: (max: number) => string;
      descriptionTooLong: (max: number) => string;
      errorCodeTooLong: (max: number) => string;
      appVersionTooLong: (max: number) => string;
      osPlatformTooLong: (max: number) => string;
      hardwareLabelTooLong: (max: number) => string;
    };
    submitFailedFallback: string;
    signedInNotice: string;
    viewMyFeedback: string;
    categoryLegend: string;
    titleLabel: string;
    titlePlaceholder: string;
    descriptionLabel: string;
    envToggle: string;
    errorCodeLabel: string;
    errorCodePlaceholder: string;
    appVersionLabel: string;
    appVersionPlaceholder: string;
    osLabel: string;
    osPlaceholder: string;
    hardwareLabel: string;
    hardwarePlaceholder: string;
    screenshotsLabel: string;
    screenshotsDropPrompt: string;
    screenshotsHint: (maxCount: number, maxMiB: number) => string;
    screenshotsAddButton: string;
    screenshotRemoveAria: (name: string) => string;
    submitting: string;
    submit: string;
    useGitHubIssuesInstead: string;
  };
  myFeedback: {
    heading: (count: number) => string;
    submitNew: string;
    loadFailed: (msg: string) => string;
    emptyBefore: string;
    emptyLinkLabel: string;
    emptyAfter: string;
    versionMeta: (version: string) => string;
    viewDiagnostics: string;
    adminReplyTitle: string;
    maintainerFallback: string;
    githubIssuePrefix: string;
    opensInNewTabSr: string;
    closeButton: string;
    closeConfirmPrompt: string;
    confirmClose: string;
    processing: string;
    cancel: string;
    closedNotice: string;
    closeFailedFallback: string;
    deleteButton: string;
    confirmDelete: string;
    deleting: string;
    deleteWarning: string;
    deleteActionFailed: (msg: string) => string;
    deleteFallbackError: string;
  };
  attachments: {
    sectionTitle: (count: number) => string;
    loading: string;
    loadError: string;
    retryLoad: string;
    openPreviewAria: (name: string) => string;
    prevAria: string;
    nextAria: string;
    closeAria: string;
    closeLabel: string;
  };
}

const COMMUNITY_FEEDBACK_MESSAGES: Record<Locale, CommunityFeedbackMessages> = {
  en: {
    page: {
      metaTitle: "Feedback",
      metaDescription:
        "Submit bug reports, feature suggestions, or model and inference engine requests to InferYard and EvoLocal Lab.",
      heading: "Feedback & Suggestions",
      subtitle:
        "Report issues or suggest improvements for InferYard Studio, CLI, or this site. Feedback is visible only to you and maintainers, with progress synced to My Space.",
    },
    api: {
      supabaseNotConfigured:
        "Supabase connection is not configured (set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).",
      supabaseUrlNotConfigured: "Supabase service URL is not configured.",
      signInWithGitHubRequired: "Please sign in with GitHub first.",
      networkRequestFailed: (detail) => `Network request failed: ${detail}`,
      feedbackServiceUnavailable: "Unable to reach the feedback service.",
      invalidSubmitResponse:
        "Feedback was submitted, but the server returned an unexpected response. Check My Space to confirm.",
      invalidTicketsResponse:
        "Unexpected format in feedback ticket data. Please refresh and try again.",
      closeTicketFailed: "Failed to close feedback. Please try again later.",
      deleteTicketFailed: "Failed to delete feedback. Please try again later.",
      deleteTicketNotFound:
        "Feedback record not found or already deleted. Refresh and try again.",
      sessionExpired: "Your session has expired. Please sign in with GitHub again.",
      githubIdentityRequired:
        "A verified GitHub account is required to submit feedback. Please sign in again.",
      accountBlocked:
        "This account is restricted from submitting feedback. Contact maintainers via GitHub Issues if you have questions.",
      payloadTooLarge:
        "Submission exceeds the size limit. Shorten the description or reduce screenshot size and try again.",
      tooManyScreenshots: (max) => `Up to ${max} screenshots are allowed per feedback ticket.`,
      emptyScreenshot: "Selected image file is empty.",
      invalidScreenshotType: "Only PNG, JPEG, and WebP images are supported.",
      screenshotTooLarge: (maxMiB) => `Each screenshot must be ${maxMiB} MiB or smaller.`,
      invalidMultipartPayload: "Upload payload could not be read. Please try again.",
      screenshotUploadFailed: "Screenshot upload failed and the ticket was not created. Please try again.",
      screenshotUploadIncomplete:
        "Screenshot upload failed and rollback could not be confirmed. Check My Feedback before retrying.",
      attachmentCleanupFailed: "Failed to remove attached screenshots. Please try again.",
      attachmentUrlsFailed: "Failed to load screenshot links.",
      rateLimitExceeded: (limit) =>
        `Too many submissions. You can submit up to ${limit} feedback tickets per hour. Please try again later.`,
      invalidPayload:
        "Please check the form fields (title is required and must be 140 characters or fewer).",
      submitFailedWithCode: (code) => `Submission failed (${code})`,
      submitFailedWithStatus: (status) => `Submission failed (HTTP ${status})`,
    },
    form: {
      descriptionPlaceholders: {
        bug: "Include reproduction steps, expected vs. actual behavior, and what happened right before the issue.",
        feature: "Describe the problem you want to solve, the target workflow, and the expected interaction.",
        model_request:
          "Specify the model or inference engine name, quantization format, hardware setup, and target benchmark suite.",
        other: "Add relevant context, links, or catalog entry names.",
      },
      notConfiguredDesc:
        "Supabase connection is not configured in this environment, so online feedback submission is unavailable. You can submit directly via GitHub Issues.",
      goToGitHubIssues: "Open GitHub Issues",
      checkingAuth: "Checking sign-in status...",
      signInHeading: "Sign in with GitHub to submit feedback",
      signInDesc:
        "Uses the same GitHub account as InferYard Studio / CLI. After submitting, track triage status, maintainer replies, and linked GitHub Issues in My Space.",
      signInButton: "Sign in with GitHub",
      receiptBadge: (id) => `Feedback received · #${id}`,
      receiptIdLabel: "Ticket ID",
      receiptCategoryLabel: "Category",
      receiptStatusLabel: "Status",
      receiptAttachmentsLabel: "Screenshots",
      receiptAttachmentsValue: (count) => `${count} attached`,
      receiptDesc:
        "Status updates, maintainer replies, and any linked GitHub Issue will sync to your My Space workspace.",
      viewInMySpace: "View progress in My Space",
      submitAnother: "Submit another",
      validation: {
        titleRequired: "Please enter a feedback title.",
        titleTooLong: (max) => `Title cannot exceed ${max} characters.`,
        descriptionTooLong: (max) => `Details cannot exceed ${max} characters.`,
        errorCodeTooLong: (max) => `Error code cannot exceed ${max} characters.`,
        appVersionTooLong: (max) => `App / CLI version cannot exceed ${max} characters.`,
        osPlatformTooLong: (max) => `Operating system cannot exceed ${max} characters.`,
        hardwareLabelTooLong: (max) => `Hardware specs cannot exceed ${max} characters.`,
      },
      submitFailedFallback: "Failed to submit feedback. Please try again later.",
      signedInNotice: "Signed in with GitHub. This feedback will be linked to your workspace.",
      viewMyFeedback: "View my feedback →",
      categoryLegend: "Category",
      titleLabel: "Title (required)",
      titlePlaceholder:
        "Summarize the issue or request in one sentence, e.g. Studio times out pulling Qwen3 GGUF",
      descriptionLabel: "Details (optional)",
      envToggle: "Add version & hardware details (optional)",
      errorCodeLabel: "Error code",
      errorCodePlaceholder: "e.g. ERR_ENGINE_START_FAILED",
      appVersionLabel: "App / CLI version",
      appVersionPlaceholder: "e.g. inferyard 0.4.2",
      osLabel: "Operating system",
      osPlaceholder: "e.g. macOS 15.3 / Windows 11 / Ubuntu 24.04",
      hardwareLabel: "Hardware",
      hardwarePlaceholder: "e.g. Apple M4 Max 64GB / RTX 4090 24GB",
      screenshotsLabel: "Screenshots (optional)",
      screenshotsDropPrompt: "Drop, paste, or select screenshots",
      screenshotsHint: (maxCount, maxMiB) =>
        `PNG / JPEG / WebP · up to ${maxCount} images, ${maxMiB} MiB each`,
      screenshotsAddButton: "Choose images",
      screenshotRemoveAria: (name) => `Remove ${name}`,
      submitting: "Submitting...",
      submit: "Submit feedback",
      useGitHubIssuesInstead: "Use GitHub Issues instead",
    },
    myFeedback: {
      heading: (count) => `My Feedback (${count})`,
      submitNew: "Submit new feedback →",
      loadFailed: (msg) => `Failed to load feedback tickets: ${msg}`,
      emptyBefore:
        "No feedback tickets yet. Submit bug reports directly from InferYard Studio or CLI, or visit the ",
      emptyLinkLabel: "Feedback page",
      emptyAfter: " to share suggestions.",
      versionMeta: (version) => `Version ${version}`,
      viewDiagnostics: "View attached diagnostics",
      adminReplyTitle: "Maintainer reply",
      maintainerFallback: "Maintainer",
      githubIssuePrefix: "GitHub Issue: ",
      opensInNewTabSr: " (opens in a new tab)",
      closeButton: "Close feedback",
      closeConfirmPrompt: "Mark this feedback ticket as closed?",
      confirmClose: "Confirm close",
      processing: "Processing...",
      cancel: "Cancel",
      closedNotice: "Feedback ticket closed.",
      closeFailedFallback: "Failed to close feedback.",
      deleteButton: "Delete",
      confirmDelete: "Confirm delete",
      deleting: "Processing...",
      deleteWarning:
        "Once deleted, this feedback ticket, its screenshots, and attached diagnostics will be permanently removed.",
      deleteActionFailed: (msg) => `Action failed: ${msg}`,
      deleteFallbackError: "Request failed. Please try again.",
    },
    attachments: {
      sectionTitle: (count) => `Screenshots (${count})`,
      loading: "Loading screenshots...",
      loadError: "Unable to load screenshot.",
      retryLoad: "Retry",
      openPreviewAria: (name) => `Open preview for ${name}`,
      prevAria: "Previous screenshot",
      nextAria: "Next screenshot",
      closeAria: "Close preview",
      closeLabel: "Close",
    },
  },
  zh: {
    page: {
      metaTitle: "问题反馈",
      metaDescription:
        "向 InferYard 与 EvoLocal Lab 提交 Bug 反馈、功能建议或模型与推理引擎支持需求。",
      heading: "问题反馈与建议",
      subtitle:
        "提交 InferYard Studio、CLI 或站点相关的问题与建议。反馈仅对你本人与维护者可见，处理进展会同步到「我的空间」。",
    },
    api: {
      supabaseNotConfigured:
        "未配置 Supabase 连接（请设置 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY）",
      supabaseUrlNotConfigured: "未配置 Supabase 服务地址。",
      signInWithGitHubRequired: "请先使用 GitHub 登录。",
      networkRequestFailed: (detail) => `网络请求失败：${detail}`,
      feedbackServiceUnavailable: "无法连接到反馈服务。",
      invalidSubmitResponse: "反馈已提交，但服务端返回格式异常，请前往「我的空间」查看。",
      invalidTicketsResponse: "反馈记录数据格式异常，请刷新重试。",
      closeTicketFailed: "关闭反馈失败，请稍后重试。",
      deleteTicketFailed: "删除反馈失败，请稍后重试。",
      deleteTicketNotFound: "反馈记录不存在或已被删除，请刷新后重试。",
      sessionExpired: "登录状态已失效，请重新使用 GitHub 登录。",
      githubIdentityRequired: "需要已验证的 GitHub 账号才能提交反馈，请重新登录。",
      accountBlocked: "当前账号已被限制提交，如有疑问请通过 GitHub Issues 联系维护者。",
      payloadTooLarge: "提交内容超出大小上限，请精简描述或压缩截图后重试。",
      tooManyScreenshots: (max) => `每条反馈最多附带 ${max} 张截图。`,
      emptyScreenshot: "所选图片文件为空。",
      invalidScreenshotType: "仅支持 PNG、JPEG 和 WebP 格式的图片。",
      screenshotTooLarge: (maxMiB) => `单张截图不能超过 ${maxMiB} MiB。`,
      invalidMultipartPayload: "上传数据格式异常，请重试。",
      screenshotUploadFailed: "截图上传失败，反馈未创建，请稍后重试。",
      screenshotUploadIncomplete: "截图上传失败且无法确认是否已回滚，重试前请先在「我的反馈」中确认。",
      attachmentCleanupFailed: "清理附带截图失败，请稍后重试。",
      attachmentUrlsFailed: "加载截图链接失败。",
      rateLimitExceeded: (limit) =>
        `提交过于频繁，每小时最多提交 ${limit} 条反馈，请稍后再试。`,
      invalidPayload: "请检查表单字段（标题不能为空且不超过 140 字）。",
      submitFailedWithCode: (code) => `提交失败（${code}）`,
      submitFailedWithStatus: (status) => `提交失败（HTTP ${status}）`,
    },
    form: {
      descriptionPlaceholders: {
        bug: "建议写明复现步骤、预期行为、实际现象，以及触发前后的操作。",
        feature: "描述希望解决的问题、目标场景与期望交互。",
        model_request: "注明模型或推理引擎名称、量化格式、硬件环境与想跑的评测套件。",
        other: "补充问题背景、相关链接或条目名称。",
      },
      notConfiguredDesc:
        "当前环境未配置 Supabase 连接，暂无法在线提交反馈。你也可以直接通过 GitHub Issues 提交。",
      goToGitHubIssues: "前往 GitHub Issues",
      checkingAuth: "正在核对登录状态...",
      signInHeading: "登录 GitHub 账号后提交反馈",
      signInDesc:
        "与 InferYard Studio / CLI 共用同一套 GitHub 登录态。提交后可在「我的空间」实时查看排查状态、管理员回复与关联的 GitHub Issue。",
      signInButton: "使用 GitHub 登录",
      receiptBadge: (id) => `已收到反馈 · #${id}`,
      receiptIdLabel: "编号",
      receiptCategoryLabel: "分类",
      receiptStatusLabel: "当前状态",
      receiptAttachmentsLabel: "截图附件",
      receiptAttachmentsValue: (count) => `${count} 张`,
      receiptDesc:
        "后续状态变更、管理员回复与关联的 GitHub Issue 都会同步显示在你的个人空间里。",
      viewInMySpace: "在「我的空间」查看进度",
      submitAnother: "继续提交另一条",
      validation: {
        titleRequired: "请填写反馈标题。",
        titleTooLong: (max) => `标题不能超过 ${max} 字。`,
        descriptionTooLong: (max) => `详细说明不能超过 ${max} 字。`,
        errorCodeTooLong: (max) => `错误码不能超过 ${max} 字。`,
        appVersionTooLong: (max) => `客户端 / CLI 版本不能超过 ${max} 字。`,
        osPlatformTooLong: (max) => `操作系统不能超过 ${max} 字。`,
        hardwareLabelTooLong: (max) => `硬件配置不能超过 ${max} 字。`,
      },
      submitFailedFallback: "提交反馈失败，请稍后重试。",
      signedInNotice: "已使用 GitHub 账号登录，反馈将关联到你的个人空间。",
      viewMyFeedback: "查看我的反馈 →",
      categoryLegend: "反馈分类",
      titleLabel: "标题（必填）",
      titlePlaceholder: "用一句话概括问题或建议，例如：Studio 拉取 Qwen3 GGUF 时提示连接超时",
      descriptionLabel: "详细说明（可选）",
      envToggle: "补充版本与硬件信息（可选）",
      errorCodeLabel: "错误码",
      errorCodePlaceholder: "例如：ERR_ENGINE_START_FAILED",
      appVersionLabel: "客户端 / CLI 版本",
      appVersionPlaceholder: "例如：inferyard 0.4.2",
      osLabel: "操作系统",
      osPlaceholder: "例如：macOS 15.3 / Windows 11 / Ubuntu 24.04",
      hardwareLabel: "硬件配置",
      hardwarePlaceholder: "例如：Apple M4 Max 64GB / RTX 4090 24GB",
      screenshotsLabel: "截图附件（可选）",
      screenshotsDropPrompt: "拖拽、粘贴或选择截图",
      screenshotsHint: (maxCount, maxMiB) =>
        `PNG / JPEG / WebP · 最多 ${maxCount} 张，单张 ≤ ${maxMiB} MiB`,
      screenshotsAddButton: "选择图片",
      screenshotRemoveAria: (name) => `移除 ${name}`,
      submitting: "提交中...",
      submit: "提交反馈",
      useGitHubIssuesInstead: "改用 GitHub Issues",
    },
    myFeedback: {
      heading: (count) => `我的反馈 (${count})`,
      submitNew: "提交新反馈 →",
      loadFailed: (msg) => `加载反馈列表失败：${msg}`,
      emptyBefore: "暂无反馈记录。你可以在 InferYard Studio、CLI 中直接提交故障报告，或前往 ",
      emptyLinkLabel: "问题反馈页",
      emptyAfter: " 提交建议。",
      versionMeta: (version) => `版本 ${version}`,
      viewDiagnostics: "查看附带的诊断信息",
      adminReplyTitle: "管理员回复",
      maintainerFallback: "维护者",
      githubIssuePrefix: "GitHub Issue: ",
      opensInNewTabSr: "（在新标签页打开）",
      closeButton: "关闭反馈",
      closeConfirmPrompt: "确认将这条反馈标记为已关闭？",
      confirmClose: "确认关闭",
      processing: "处理中...",
      cancel: "取消",
      closedNotice: "已关闭该反馈。",
      closeFailedFallback: "关闭反馈失败",
      deleteButton: "删除",
      confirmDelete: "确认删除",
      deleting: "处理中...",
      deleteWarning: "删除后，这条反馈及附带的截图与诊断数据将永久移除，无法恢复。",
      deleteActionFailed: (msg) => `操作失败：${msg}`,
      deleteFallbackError: "请求失败，请重试。",
    },
    attachments: {
      sectionTitle: (count) => `截图附件 (${count})`,
      loading: "加载截图中...",
      loadError: "截图加载失败",
      retryLoad: "重试",
      openPreviewAria: (name) => `查看大图：${name}`,
      prevAria: "上一张截图",
      nextAria: "下一张截图",
      closeAria: "关闭预览",
      closeLabel: "关闭",
    },
  },
};

export function getCommunityFeedbackMessages(
  locale: Locale = DEFAULT_LOCALE,
): CommunityFeedbackMessages {
  return COMMUNITY_FEEDBACK_MESSAGES[locale];
}
