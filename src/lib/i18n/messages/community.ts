import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export interface CommunityMessages {
  clientApi: {
    supabaseNotConfigured: string;
    signInRequired: string;
    deleteSubmissionFailed: string;
    deleteSubmissionNotFound: string;
  };
  mePage: {
    metaTitle: string;
    metaDescription: string;
    heading: string;
  };
  me: {
    notConfiguredBadge: string;
    notConfiguredDesc: string;
    loadingBadge: string;
    loadingDesc: string;
    oauthBadge: string;
    signInHeading: string;
    signInDesc: string;
    signInButton: string;
    adminConsole: string;
    viewPublicProfile: string;
    signOut: string;
    displayNameLabel: string;
    bioLabel: string;
    bioPlaceholder: string;
    saving: string;
    saveProfile: string;
    profileSaved: string;
    profileSaveFailed: string;
    loadFeedbackFailed: string;
    loadSubmissionsFailed: string;
    submissionsLoadMoreFailed: string;
    feedbackLoadMoreFailed: string;
    loadAccountFailed: string;
    submissionsHeading: (count: number) => string;
    browseBenchmarks: string;
    noSubmissions: string;
  };
  submissionCard: {
    reasoningTag: (mode: string) => string;
    hardwareLabel: string;
    speedLabel: (metric: string) => string;
    passRateLabel: string;
    osBreakdownLabel: string;
    agentSummaryLabel: string;
    visibilityLabel: string;
    resourcesLabel: string;
    ramLabel: string;
    vramLabel: string;
    latencyLabel: string;
    rejectReason: (reason: string) => string;
    rejectedReadOnly: string;
    deleteButton: string;
    confirmDelete: string;
    deleting: string;
    deleteWarning: string;
    deleteActionFailed: (msg: string) => string;
    deleteFallbackError: string;
    visibilityPreference: string;
    noteLabel: string;
    notePlaceholder: string;
    saving: string;
    saveChanges: string;
    saved: string;
    saveFailed: string;
    withdraw: string;
    withdrawing: string;
    confirmWithdraw: string;
    cancel: string;
    withdrawnOffline: string;
    withdrawn: string;
    withdrawFailed: string;
  };
  userSpacePage: {
    metaTitle: string;
    metaDescription: string;
  };
  userSpace: {
    notConfigured: string;
    missingLoginBefore: string;
    missingLoginMiddle: string;
    benchmarksLink: string;
    missingLoginAfter: string;
    loadingUser: (login: string) => string;
    loadingSpace: string;
    loadFailed: string;
    loadSubmissionsFailed: string;
    userNotFoundBefore: string;
    userNotFoundAfter: string;
    joinedAt: (date: string) => string;
    githubProfile: string;
    opensInNewTabSr: string;
    publicSubmissionsHeading: (count: number) => string;
    viewAllBenchmarks: string;
    noPublicSubmissions: string;
    columns: {
      artifact: string;
      hardware: string;
      engineBackend: string;
      suiteReasoning: string;
      speed: string;
      passRate: string;
      resources: string;
      latencyP50: string;
      verifiedDate: string;
    };
    verifiedAt: (date: string) => string;
    ramLabel: string;
    vramLabel: string;
  };
  authCallback: {
    authErrorBadge: string;
    authenticatingBadge: string;
    supabaseNotConfigured: string;
    oauthFailed: (detail: string) => string;
    exchangeFailedFallback: string;
    backToMySpace: string;
    completingSignIn: string;
    verifyingSignIn: string;
  };
}

const COMMUNITY_MESSAGES: Record<Locale, CommunityMessages> = {
  en: {
    clientApi: {
      supabaseNotConfigured:
        "Supabase connection is not configured (set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).",
      signInRequired: "Please sign in first.",
      deleteSubmissionFailed: "Delete failed. Please try again later.",
      deleteSubmissionNotFound: "Record not found or not yet withdrawn. Refresh and try again.",
    },
    mePage: {
      metaTitle: "My Space",
      metaDescription:
        "Manage your EvoLocal Lab profile, InferYard benchmark submissions, and feedback tickets.",
      heading: "My Space & Submissions",
    },
    me: {
      notConfiguredBadge: "NOT CONFIGURED",
      notConfiguredDesc: "Supabase client environment variables are not configured for this site.",
      loadingBadge: "LOADING",
      loadingDesc: "Loading your account and submissions...",
      oauthBadge: "GITHUB OAUTH",
      signInHeading: "Sign in to manage your benchmarks and feedback",
      signInDesc:
        "Use the same GitHub account as InferYard Studio / CLI to check benchmark verification status, manage feedback tickets, and read maintainer replies.",
      signInButton: "Sign in with GitHub",
      adminConsole: "Admin Console",
      viewPublicProfile: "Public Profile",
      signOut: "Sign out",
      displayNameLabel: "Display name",
      bioLabel: "Short bio (public, up to 280 chars)",
      bioPlaceholder: "e.g. Primary test rigs: Mac Studio M4 Max / RTX 4090",
      saving: "Saving...",
      saveProfile: "Save profile",
      profileSaved: "Profile updated.",
      profileSaveFailed: "Failed to update profile.",
      loadFeedbackFailed: "Failed to load feedback.",
      loadSubmissionsFailed: "Failed to load submissions.",
      submissionsLoadMoreFailed: "Failed to load more submissions.",
      feedbackLoadMoreFailed: "Failed to load more feedback tickets.",
      loadAccountFailed: "Failed to load account data.",
      submissionsHeading: (count) => `My Benchmark Submissions (${count})`,
      browseBenchmarks: "Browse Benchmarks →",
      noSubmissions:
        'No benchmark submissions yet. Click "Push to Community" in an InferYard Studio report or upload via CLI to manage them here.',
    },
    submissionCard: {
      reasoningTag: (mode) => `Reasoning: ${mode}`,
      hardwareLabel: "Hardware",
      speedLabel: (metric) => `Speed (${metric})`,
      passRateLabel: "Pass Rate",
      osBreakdownLabel: "By OS",
      agentSummaryLabel: "Agent Interaction",
      visibilityLabel: "Visibility",
      resourcesLabel: "Resources",
      ramLabel: "RAM",
      vramLabel: "VRAM",
      latencyLabel: "Latency P50 / P95",
      rejectReason: (reason) => `Not listed: ${reason}`,
      rejectedReadOnly: "Locked after review",
      deleteButton: "Delete",
      confirmDelete: "Confirm delete",
      deleting: "Processing...",
      deleteWarning:
        "Once deleted, this submission and its note cannot be recovered. Withdrawn records cannot be re-submitted; run a new benchmark to upload again.",
      deleteActionFailed: (msg) => `Action failed: ${msg}`,
      deleteFallbackError: "Request failed. Please try again.",
      visibilityPreference: "Attribution",
      noteLabel: "Environment note (visible only to you and maintainers, up to 280 chars)",
      notePlaceholder: "e.g. Ambient 24°C, plugged-in performance mode, driver version...",
      saving: "Saving...",
      saveChanges: "Save changes",
      saved: "Saved.",
      saveFailed: "Failed to save.",
      withdraw: "Withdraw",
      withdrawing: "Withdrawing...",
      confirmWithdraw: "Confirm withdraw",
      cancel: "Cancel",
      withdrawnOffline: "Withdrawn and removed from the public leaderboard.",
      withdrawn: "Withdrawn.",
      withdrawFailed: "Failed to withdraw.",
    },
    userSpacePage: {
      metaTitle: "User Space",
      metaDescription:
        "View public InferYard local model benchmark records from EvoLocal Lab community contributors.",
    },
    userSpace: {
      notConfigured: "Supabase client connection is not configured for this site.",
      missingLoginBefore: "Specify a username to view, e.g. ",
      missingLoginMiddle: ", or browse ",
      benchmarksLink: "Benchmarks",
      missingLoginAfter: ".",
      loadingUser: (login) => `Loading public benchmark records for @${login}...`,
      loadingSpace: "Loading user space...",
      loadFailed: "Failed to load user space.",
      loadSubmissionsFailed: "Failed to load public submissions.",
      userNotFoundBefore: "No public space found for ",
      userNotFoundAfter: ".",
      joinedAt: (date) => `Joined ${date}`,
      githubProfile: "GitHub Profile ↗",
      opensInNewTabSr: " (opens in a new tab)",
      publicSubmissionsHeading: (count) => `Public Benchmark Records (${count})`,
      viewAllBenchmarks: "View all community benchmarks →",
      noPublicSubmissions: "This contributor has not published any attributed benchmark records yet.",
      columns: {
        artifact: "Model Artifact",
        hardware: "Hardware",
        engineBackend: "Engine / Backend",
        suiteReasoning: "Suite / Reasoning",
        speed: "Speed",
        passRate: "Pass Rate",
        resources: "Resources",
        latencyP50: "Latency P50",
        verifiedDate: "Verified",
      },
      verifiedAt: (date) => `Verified ${date}`,
      ramLabel: "RAM",
      vramLabel: "VRAM",
    },
    authCallback: {
      authErrorBadge: "AUTH ERROR",
      authenticatingBadge: "AUTHENTICATING",
      supabaseNotConfigured: "Supabase connection is not configured.",
      oauthFailed: (detail) => `GitHub sign-in failed: ${detail}`,
      exchangeFailedFallback: "Failed to complete sign-in session exchange. Please try again.",
      backToMySpace: "Back to My Space",
      completingSignIn: "Completing GitHub sign-in and syncing your workspace...",
      verifyingSignIn: "Verifying sign-in status...",
    },
  },
  zh: {
    clientApi: {
      supabaseNotConfigured:
        "未配置 Supabase 连接（请设置 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY）",
      signInRequired: "请先登录",
      deleteSubmissionFailed: "删除失败，请稍后重试。",
      deleteSubmissionNotFound: "记录不存在或尚未撤回，请刷新后重试。",
    },
    mePage: {
      metaTitle: "我的空间",
      metaDescription: "管理你的 EvoLocal Lab 个人资料与 InferYard 测评提交记录。",
      heading: "我的空间与测评提交",
    },
    me: {
      notConfiguredBadge: "未配置",
      notConfiguredDesc: "当前站点尚未配置 Supabase 客户端环境变量。",
      loadingBadge: "加载中",
      loadingDesc: "正在加载你的账号与提交记录...",
      oauthBadge: "GitHub 登录",
      signInHeading: "登录管理你的测评提交与反馈",
      signInDesc:
        "使用与 InferYard Studio / CLI 相同的 GitHub 账号登录，即可查看测评核实状态、管理问题反馈与管理员回复。",
      signInButton: "使用 GitHub 登录",
      adminConsole: "管理后台",
      viewPublicProfile: "查看公开主页",
      signOut: "退出登录",
      displayNameLabel: "显示名称",
      bioLabel: "一句话简介（公开展示，≤280 字）",
      bioPlaceholder: "例如：常驻测试设备 Mac Studio M4 Max / RTX 4090",
      saving: "保存中...",
      saveProfile: "保存资料",
      profileSaved: "个人资料已更新。",
      profileSaveFailed: "资料更新失败",
      loadFeedbackFailed: "加载反馈失败",
      loadSubmissionsFailed: "加载测评提交失败",
      submissionsLoadMoreFailed: "加载更多提交失败",
      feedbackLoadMoreFailed: "加载更多反馈失败",
      loadAccountFailed: "加载个人数据失败",
      submissionsHeading: (count) => `我的测评提交 (${count})`,
      browseBenchmarks: "浏览公开实测榜单 →",
      noSubmissions:
        "暂无测评记录。在 InferYard Studio 的测评报告中点击「推送到社区」，或通过 CLI 上传后，即可在这里管理提交。",
    },
    submissionCard: {
      reasoningTag: (mode) => `思考:${mode}`,
      hardwareLabel: "硬件",
      speedLabel: (metric) => `速度 (${metric})`,
      passRateLabel: "通过率",
      osBreakdownLabel: "分系统通过率",
      agentSummaryLabel: "Agent 交互",
      visibilityLabel: "展示方式",
      resourcesLabel: "资源占用",
      ramLabel: "内存",
      vramLabel: "显存",
      latencyLabel: "延迟 P50 / P95",
      rejectReason: (reason) => `未通过说明：${reason}`,
      rejectedReadOnly: "未通过，记录已锁定不可编辑",
      deleteButton: "删除",
      confirmDelete: "确认删除",
      deleting: "处理中...",
      deleteWarning:
        "删除后，这条提交和备注无法恢复。已撤回的测评清单不可再次提交，如需重新上榜请重新运行测评。",
      deleteActionFailed: (msg) => `操作失败：${msg}`,
      deleteFallbackError: "请求失败，请重试。",
      visibilityPreference: "署名偏好",
      noteLabel: "环境备注（仅自己与后台可见，≤280 字）",
      notePlaceholder: "例如：室温 24°C、插电性能模式、驱动版本...",
      saving: "保存中...",
      saveChanges: "保存更改",
      saved: "已保存。",
      saveFailed: "保存失败",
      withdraw: "撤回",
      withdrawing: "撤回中...",
      confirmWithdraw: "确认撤回",
      cancel: "取消",
      withdrawnOffline: "已撤回并从公开榜单下线。",
      withdrawn: "已撤回。",
      withdrawFailed: "撤回失败",
    },
    userSpacePage: {
      metaTitle: "用户空间",
      metaDescription: "查看 EvoLocal Lab 社区贡献者的公开 InferYard 本地模型实测记录。",
    },
    userSpace: {
      notConfigured: "当前站点尚未配置 Supabase 客户端连接。",
      missingLoginBefore: "请指定要查看的用户名，例如 ",
      missingLoginMiddle: "，或前往 ",
      benchmarksLink: "实测榜单",
      missingLoginAfter: "。",
      loadingUser: (login) => `正在加载 @${login} 的公开实测记录...`,
      loadingSpace: "正在加载用户空间...",
      loadFailed: "加载用户空间失败",
      loadSubmissionsFailed: "加载公开实测记录失败",
      userNotFoundBefore: "未找到用户 ",
      userNotFoundAfter: " 的公开空间。",
      joinedAt: (date) => `加入于 ${date}`,
      githubProfile: "GitHub 主页 ↗",
      opensInNewTabSr: "（在新标签页打开）",
      publicSubmissionsHeading: (count) => `公开实测记录 (${count})`,
      viewAllBenchmarks: "查看全部实测榜单 →",
      noPublicSubmissions: "该用户暂未公开发布署名实测记录。",
      columns: {
        artifact: "模型制品",
        hardware: "硬件",
        engineBackend: "引擎 / 后端",
        suiteReasoning: "测评集 / 思考",
        speed: "速度",
        passRate: "通过率",
        resources: "资源占用",
        latencyP50: "延迟 P50",
        verifiedDate: "核实日期",
      },
      verifiedAt: (date) => `核实 ${date}`,
      ramLabel: "内存",
      vramLabel: "显存",
    },
    authCallback: {
      authErrorBadge: "登录出错",
      authenticatingBadge: "正在验证",
      supabaseNotConfigured: "未配置 Supabase 连接。",
      oauthFailed: (detail) => `GitHub 登录失败：${detail}`,
      exchangeFailedFallback: "登录状态交换失败，请重试。",
      backToMySpace: "返回我的空间",
      completingSignIn: "正在完成 GitHub 登录并同步用户空间...",
      verifyingSignIn: "正在验证登录状态...",
    },
  },
};

export function getCommunityMessages(locale: Locale = DEFAULT_LOCALE): CommunityMessages {
  return COMMUNITY_MESSAGES[locale];
}
