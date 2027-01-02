import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import type {
  AgentCompletionStatus,
  AgentPrefillSource,
  AgentProtocolMode,
  AgentSortKey,
} from "@/modules/community/agent-interaction";

export interface BenchmarksAgentInteractionMessages {
  suiteLabel: string;
  sortLabels: Record<AgentSortKey, string>;
  scenarioFilter: {
    ariaLabel: string;
    allScenarios: string;
    label: string;
  };
  columns: {
    taskStability: string;
    contextDepth: string;
    coldPrefill: string;
    warmFeel: string;
    longCtxDecode: string;
  };
  summaryTopLabels: {
    coldPrefill: string;
    warmTtft: string;
    longCtxDecode: string;
    cacheHit: string;
    toolValid: string;
  };
  mobileLabels: {
    contextDepth: string;
    coldPrefill: string;
    warmFeel: string;
    longCtxDecode: string;
    toolStability: string;
  };
  cells: {
    toolPrefix: string;
    cachePrefix: string;
    ttftPrefix: string;
    bridgeBadge: string;
    bridgeTitle: string;
    sweetSpotReached: string;
    sweetSpotMissed: string;
    sweetSpotReachedTitle: string;
    sweetSpotMissedTitle: string;
    compactions: (count: number) => string;
    protocolErrors: (count: number) => string;
    decayVs: (pct: string, bucket: string) => string;
  };
  protocolModes: Record<AgentProtocolMode, string>;
  prefillSources: Record<AgentPrefillSource, string>;
  completionStatuses: Record<AgentCompletionStatus, string>;
  detail: {
    heading: string;
    agentVersionLabel: string;
    protocolLabel: string;
    scenarioTierLabel: string;
    completionLabel: string;
    partialPassLabel: string;
    prefixStabilityLabel: string;
    incrementalPrefillLabel: string;
    toolCallsLabel: string;
    compactionLabel: string;
    timeSplitLabel: string;
    turnsAndCalls: (turns: number, calls: number, errors: number) => string;
    timeSplitValue: (wall: string, model: string, overhead: string) => string;
    curveHeading: string;
    curveColumns: {
      bucket: string;
      tokenRange: string;
      turns: string;
      decodeTps: string;
      warmTtft: string;
    };
  };
}

const EN_AGENT_MESSAGES: BenchmarksAgentInteractionMessages = {
  suiteLabel: "Agent Interaction",
  sortLabels: {
    pass_rate: "Task Pass Rate",
    cold_prefill: "Cold Prefill",
    warm_ttft: "Warm TTFT",
    cache_hit: "KV Cache Hit",
    tool_valid: "Tool Valid",
  },
  scenarioFilter: {
    ariaLabel: "Filter by scenario",
    allScenarios: "All scenarios",
    label: "Scenario",
  },
  columns: {
    taskStability: "Task / Tools",
    contextDepth: "Context Depth",
    coldPrefill: "Cold Prefill",
    warmFeel: "Warm Feel",
    longCtxDecode: "Long-Ctx Decode",
  },
  summaryTopLabels: {
    coldPrefill: "Top Cold Prefill",
    warmTtft: "Lowest Warm TTFT",
    longCtxDecode: "Top Long-Ctx Decode",
    cacheHit: "Top KV Cache Hit",
    toolValid: "Top Tool Valid",
  },
  mobileLabels: {
    contextDepth: "Context Depth",
    coldPrefill: "Cold Prefill",
    warmFeel: "Warm Feel",
    longCtxDecode: "Long-Ctx Decode",
    toolStability: "Tool Stability",
  },
  cells: {
    toolPrefix: "Tool",
    cachePrefix: "Cache",
    ttftPrefix: "TTFT",
    bridgeBadge: "Bridge",
    bridgeTitle: "Responses-to-Chat bridge protocol (responses_to_chat_bridge)",
    sweetSpotReached: "On target",
    sweetSpotMissed: "< target",
    sweetSpotReachedTitle: "Reached target context depth",
    sweetSpotMissedTitle: "Below target context depth",
    compactions: (count) => `${count} compact`,
    protocolErrors: (count) => `${count} err`,
    decayVs: (pct, bucket) => `${pct} vs ${bucket}`,
  },
  protocolModes: {
    native_chat: "Native Chat",
    native_responses: "Native Responses",
    responses_to_chat_bridge: "Responses→Chat Bridge",
  },
  prefillSources: {
    engine: "Engine",
    client_ttft: "Client TTFT",
  },
  completionStatuses: {
    completed: "Completed",
    task_failed: "Task failed",
    tool_protocol_error: "Tool protocol error",
    context_overflow: "Context overflow",
    timeout: "Timeout",
    cancelled: "Cancelled",
    engine_error: "Engine error",
  },
  detail: {
    heading: "Agent Interaction Telemetry",
    agentVersionLabel: "Agent / Version",
    protocolLabel: "Protocol Mode",
    scenarioTierLabel: "Scenario / Tier",
    completionLabel: "Completion",
    partialPassLabel: "Partial pass",
    prefixStabilityLabel: "Prefix Stability",
    incrementalPrefillLabel: "Incremental Prefill",
    toolCallsLabel: "Turns / Tool Calls",
    compactionLabel: "Compactions",
    timeSplitLabel: "Time Split (Wall / Model / Agent)",
    turnsAndCalls: (turns, calls, errors) =>
      `${turns} turns · ${calls} calls${errors > 0 ? ` · ${errors} proto err` : ""}`,
    timeSplitValue: (wall, model, overhead) =>
      `Wall ${wall} · Model ${model} · Agent ${overhead}`,
    curveHeading: "Context Depth Curve",
    curveColumns: {
      bucket: "Bucket",
      tokenRange: "Token Range",
      turns: "Turns",
      decodeTps: "Decode (tok/s)",
      warmTtft: "Warm TTFT",
    },
  },
};

const ZH_AGENT_MESSAGES: BenchmarksAgentInteractionMessages = {
  suiteLabel: "Agent 交互",
  sortLabels: {
    pass_rate: "编码任务通过率",
    cold_prefill: "冷预填充",
    warm_ttft: "热首字延迟",
    cache_hit: "KV 缓存命中",
    tool_valid: "工具合法率",
  },
  scenarioFilter: {
    ariaLabel: "按评测场景筛选",
    allScenarios: "全部场景",
    label: "场景",
  },
  columns: {
    taskStability: "任务 / 工具稳定",
    contextDepth: "上下文深度",
    coldPrefill: "冷预填充",
    warmFeel: "热交互体感",
    longCtxDecode: "长上下文解码",
  },
  summaryTopLabels: {
    coldPrefill: "最高冷预填充",
    warmTtft: "最低热首字延迟",
    longCtxDecode: "最高长上下文解码",
    cacheHit: "最高 KV 缓存命中",
    toolValid: "最高工具合法率",
  },
  mobileLabels: {
    contextDepth: "上下文深度",
    coldPrefill: "冷预填充",
    warmFeel: "热交互体感",
    longCtxDecode: "长上下文解码",
    toolStability: "工具稳定",
  },
  cells: {
    toolPrefix: "工具",
    cachePrefix: "缓存",
    ttftPrefix: "首字",
    bridgeBadge: "桥接",
    bridgeTitle: "Responses 转 Chat 桥接协议（responses_to_chat_bridge）",
    sweetSpotReached: "深度达标",
    sweetSpotMissed: "未达标",
    sweetSpotReachedTitle: "已达目标上下文深度",
    sweetSpotMissedTitle: "未达目标上下文深度",
    compactions: (count) => `压缩 ${count}`,
    protocolErrors: (count) => `协议错 ${count}`,
    decayVs: (pct, bucket) => `${pct} 较 ${bucket}`,
  },
  protocolModes: {
    native_chat: "原生 Chat",
    native_responses: "原生 Responses",
    responses_to_chat_bridge: "Responses→Chat 桥接",
  },
  prefillSources: {
    engine: "引擎上报",
    client_ttft: "客户端 TTFT",
  },
  completionStatuses: {
    completed: "已完成",
    task_failed: "任务未通过",
    tool_protocol_error: "工具协议错误",
    context_overflow: "上下文溢出",
    timeout: "超时",
    cancelled: "已取消",
    engine_error: "引擎错误",
  },
  detail: {
    heading: "Agent 交互指标明细",
    agentVersionLabel: "Agent / 版本",
    protocolLabel: "协议模式",
    scenarioTierLabel: "场景 / 目标档位",
    completionLabel: "完成状态",
    partialPassLabel: "部分通过",
    prefixStabilityLabel: "前缀稳定性",
    incrementalPrefillLabel: "增量预填充",
    toolCallsLabel: "轮次 / 工具调用",
    compactionLabel: "上下文压缩",
    timeSplitLabel: "耗时拆分（总计 / 模型 / Agent）",
    turnsAndCalls: (turns, calls, errors) =>
      `${turns} 轮 · ${calls} 次调用${errors > 0 ? ` · ${errors} 协议错` : ""}`,
    timeSplitValue: (wall, model, overhead) =>
      `总 ${wall} · 模型 ${model} · Agent ${overhead}`,
    curveHeading: "上下文深度曲线",
    curveColumns: {
      bucket: "深度分桶",
      tokenRange: "Token 区间",
      turns: "轮次",
      decodeTps: "解码速度 (tok/s)",
      warmTtft: "热首字延迟",
    },
  },
};

const MESSAGES: Record<Locale, BenchmarksAgentInteractionMessages> = {
  en: EN_AGENT_MESSAGES,
  zh: ZH_AGENT_MESSAGES,
};

export function getBenchmarksAgentInteractionMessages(
  locale: Locale = DEFAULT_LOCALE,
): BenchmarksAgentInteractionMessages {
  return MESSAGES[locale];
}
