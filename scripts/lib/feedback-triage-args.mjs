// @ts-check
import {
  CATEGORY_SET,
  DEFAULT_FEEDBACK_OUT_DIR,
  DEFAULT_PULL_LIMIT,
  DEFAULT_SUPABASE_PROJECT_NAME,
  FEEDBACK_STATUSES,
  INFERYARD_FEEDBACK_SOURCES,
  MAX_PULL_LIMIT,
  SOURCE_SET,
  STATUS_SET,
  normalizeAdminReply,
  parseCsvList,
  parseInferYardIssueUrl,
  parsePositiveInt,
  readReplyFile,
  validateGitHubLogin,
  validateProjectRef,
} from "./feedback-triage-validators.mjs";

export * from "./feedback-triage-validators.mjs";

export const FEEDBACK_TRIAGE_USAGE = `用法：
  npm run feedback:pull -- [选项]
  npm run feedback:investigating -- --id <工单ID> [--id <工单ID>...] [选项]
  npm run feedback:resolve -- --id <工单ID> (--reply <文本> | --reply-file <路径>) [选项]
  npm run feedback:reply -- --id <工单ID> (--reply <文本> | --reply-file <路径>) [选项]

pull 选项（仅拉取 InferYard 的 studio/cli 反馈，纯只读）：
  --status <list>        状态过滤，逗号分隔或 all（默认：open）
  --source <list>        来源过滤：studio、cli（默认：studio,cli）
  --category <list>      分类过滤：bug、feature、model_request、other（默认全部）
  --limit <1-200>        最大拉取条数（默认：50）
  --out <dir>            本地输出目录（默认：.feedback-triage，已在 .gitignore 中忽略）
  --project-ref <ref>    指定 Supabase project ref
  --project-name <name>  未指定 ref 时按项目名自动发现（默认：local-ai）
  --json                 向 stdout 输出结构化 JSON 摘要
  -h, --help             显示帮助

mark-investigating 选项（受控状态流转，仅允许 InferYard open -> investigating）：
  --id <id>              工单 ID，可重复传入或用逗号分隔
  --issue-url <url>      可选，仅单条 ID 时可用，须为 https://github.com/evolocal/inferyard/issues/<n>
  --dry-run              仅打印生成的 SQL，不执行线上写入
  --project-ref <ref>    指定 Supabase project ref
  --project-name <name>  未指定 ref 时按项目名自动发现（默认：local-ai）
  --json                 向 stdout 输出结构化 JSON 结果
  -h, --help             显示帮助

resolve / reply 选项（受控写回回复，仅允许 InferYard open/investigating 工单；resolve 流转为 resolved，reply 保留原状态）：
  --id <id>              工单 ID，必填，可重复传入或用逗号分隔
  --reply <text>         管理员回复正文（1-2000 字，与 --reply-file 互斥）
  --reply-file <path>    从 UTF-8 文本文件读取管理员回复（1-2000 字，与 --reply 互斥）
  --replied-by <login>   可选，回复者 GitHub 用户名（不含 @）
  --issue-url <url>      可选，仅单条 ID 时可用，须为 https://github.com/evolocal/inferyard/issues/<n>
  --dry-run              仅打印生成的 SQL，不执行线上写入
  --project-ref <ref>    指定 Supabase project ref
  --project-name <name>  未指定 ref 时按项目名自动发现（默认：local-ai）
  --json                 向 stdout 输出结构化 JSON 结果
  -h, --help             显示帮助`;

const REPLY_COMMAND_FLAGS = new Set([
  "-h",
  "--help",
  "--id",
  "--reply",
  "--reply-file",
  "--replied-by",
  "--issue-url",
  "--dry-run",
  "--project-ref",
  "--project-name",
  "--json",
]);

/**
 * @param {string[]} argv
 * @param {number} index
 * @param {string} flag
 */
function readFlagValue(argv, index, flag) {
  const token = argv[index] ?? "";
  const eqIdx = token.indexOf("=");
  if (eqIdx !== -1) {
    const val = token.slice(eqIdx + 1).trim();
    if (!val) throw new Error(`参数 ${flag} 不能为空`);
    return { value: val, nextIndex: index };
  }
  const next = argv[index + 1];
  if (!next || next.startsWith("-")) {
    throw new Error(`参数 ${flag} 缺少值`);
  }
  return { value: next.trim(), nextIndex: index + 1 };
}

/**
 * Allows reply text starting with `-` (e.g. markdown bullet lists) while still catching missing values.
 * @param {string[]} argv
 * @param {number} index
 * @param {string} flag
 */
function readRawReplyFlagValue(argv, index, flag) {
  const token = argv[index] ?? "";
  const eqIdx = token.indexOf("=");
  if (eqIdx !== -1) {
    return { value: token.slice(eqIdx + 1), nextIndex: index };
  }
  const next = argv[index + 1];
  if (next === undefined) {
    throw new Error(`参数 ${flag} 缺少值`);
  }
  const nextFlag = next.includes("=") ? next.slice(0, next.indexOf("=")) : next;
  if (REPLY_COMMAND_FLAGS.has(nextFlag)) {
    throw new Error(`参数 ${flag} 缺少值`);
  }
  return { value: next, nextIndex: index + 1 };
}

/** @param {string[]} argv */
export function parseFeedbackTriageArgs(argv) {
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    return {
      command: /** @type {const} */ ("pull"),
      help: true,
      statuses: ["open"],
      sources: [...INFERYARD_FEEDBACK_SOURCES],
      categories: /** @type {string[]} */ ([]),
      limit: DEFAULT_PULL_LIMIT,
      outDir: DEFAULT_FEEDBACK_OUT_DIR,
      projectRef: /** @type {string | undefined} */ (undefined),
      projectName: DEFAULT_SUPABASE_PROJECT_NAME,
      json: false,
    };
  }
  const subcommand = argv[0];
  if (subcommand === "pull") return parsePullArgs(argv.slice(1));
  if (subcommand === "mark-investigating") return parseMarkInvestigatingArgs(argv.slice(1));
  if (subcommand === "resolve") return parseReplyWriteArgs(/** @type {const} */ ("resolve"), argv.slice(1));
  if (subcommand === "reply") return parseReplyWriteArgs(/** @type {const} */ ("reply"), argv.slice(1));
  throw new Error(`未知子命令：${subcommand}（仅支持 pull、mark-investigating、resolve 或 reply）`);
}

/** @param {string[]} argv */
function parsePullArgs(argv) {
  let help = false;
  let statuses = ["open"];
  let sources = [...INFERYARD_FEEDBACK_SOURCES];
  /** @type {string[]} */
  let categories = [];
  let limit = DEFAULT_PULL_LIMIT;
  let outDir = DEFAULT_FEEDBACK_OUT_DIR;
  /** @type {string | undefined} */
  let projectRef;
  let projectName = DEFAULT_SUPABASE_PROJECT_NAME;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;
    switch (flag) {
      case "-h":
      case "--help":
        help = true;
        break;
      case "--json":
        json = true;
        break;
      case "--status": {
        const res = readFlagValue(argv, i, "--status");
        i = res.nextIndex;
        if (res.value === "all") {
          statuses = [...FEEDBACK_STATUSES];
        } else {
          const parsed = parseCsvList(res.value);
          if (parsed.length === 0) throw new Error("--status 不能为空");
          for (const item of parsed) {
            if (!STATUS_SET.has(/** @type {any} */ (item))) throw new Error(`不支持的 --status 值：${item}`);
          }
          statuses = [...new Set(parsed)];
        }
        break;
      }
      case "--source": {
        const res = readFlagValue(argv, i, "--source");
        i = res.nextIndex;
        const parsed = parseCsvList(res.value);
        if (parsed.length === 0) throw new Error("--source 不能为空");
        for (const item of parsed) {
          if (!SOURCE_SET.has(/** @type {any} */ (item))) {
            throw new Error(`当前流程仅收集 InferYard 反馈（studio、cli），不支持 --source=${item}`);
          }
        }
        sources = /** @type {any} */ ([...new Set(parsed)]);
        break;
      }
      case "--category": {
        const res = readFlagValue(argv, i, "--category");
        i = res.nextIndex;
        const parsed = parseCsvList(res.value);
        if (parsed.length === 0) throw new Error("--category 不能为空");
        for (const item of parsed) {
          if (!CATEGORY_SET.has(/** @type {any} */ (item))) throw new Error(`不支持的 --category 值：${item}`);
        }
        categories = [...new Set(parsed)];
        break;
      }
      case "--limit": {
        const res = readFlagValue(argv, i, "--limit");
        i = res.nextIndex;
        const n = parsePositiveInt(res.value, "--limit");
        if (n > MAX_PULL_LIMIT) throw new Error(`--limit 不能超过 ${MAX_PULL_LIMIT}`);
        limit = n;
        break;
      }
      case "--out": {
        const res = readFlagValue(argv, i, "--out");
        i = res.nextIndex;
        outDir = res.value;
        break;
      }
      case "--project-ref": {
        const res = readFlagValue(argv, i, "--project-ref");
        i = res.nextIndex;
        projectRef = validateProjectRef(res.value);
        break;
      }
      case "--project-name": {
        const res = readFlagValue(argv, i, "--project-name");
        i = res.nextIndex;
        projectName = res.value;
        break;
      }
      default:
        throw new Error(`未知参数：${token}`);
    }
  }
  return {
    command: /** @type {const} */ ("pull"),
    help,
    statuses,
    sources,
    categories,
    limit,
    outDir,
    projectRef,
    projectName,
    json,
  };
}

function createWriteState() {
  return {
    help: false,
    idSet: /** @type {Set<number>} */ (new Set()),
    issueUrl: /** @type {ReturnType<typeof parseInferYardIssueUrl> | undefined} */ (undefined),
    dryRun: false,
    projectRef: /** @type {string | undefined} */ (undefined),
    projectName: DEFAULT_SUPABASE_PROJECT_NAME,
    json: false,
  };
}

/**
 * @param {string} flag
 * @param {string[]} argv
 * @param {number} index
 * @param {ReturnType<typeof createWriteState>} state
 * @returns {number | null}
 */
function parseCommonWriteFlag(flag, argv, index, state) {
  switch (flag) {
    case "-h":
    case "--help":
      state.help = true;
      return index;
    case "--dry-run":
      state.dryRun = true;
      return index;
    case "--json":
      state.json = true;
      return index;
    case "--id": {
      const res = readFlagValue(argv, index, "--id");
      const parts = parseCsvList(res.value);
      if (parts.length === 0) throw new Error("--id 不能为空");
      for (const part of parts) state.idSet.add(parsePositiveInt(part, "--id"));
      return res.nextIndex;
    }
    case "--issue-url": {
      const res = readFlagValue(argv, index, "--issue-url");
      state.issueUrl = parseInferYardIssueUrl(res.value);
      return res.nextIndex;
    }
    case "--project-ref": {
      const res = readFlagValue(argv, index, "--project-ref");
      state.projectRef = validateProjectRef(res.value);
      return res.nextIndex;
    }
    case "--project-name": {
      const res = readFlagValue(argv, index, "--project-name");
      state.projectName = res.value;
      return res.nextIndex;
    }
    default:
      return null;
  }
}

/** @param {string[]} argv */
function parseMarkInvestigatingArgs(argv) {
  const state = createWriteState();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;
    const nextIndex = parseCommonWriteFlag(flag, argv, i, state);
    if (nextIndex === null) throw new Error(`未知参数：${token}`);
    i = nextIndex;
  }

  const ids = [...state.idSet].sort((a, b) => a - b);
  if (!state.help && ids.length === 0) throw new Error("必须至少提供一个 --id <工单ID>");
  if (!state.help && state.issueUrl && ids.length > 1) {
    throw new Error("--issue-url 仅允许在传入单个 --id 时使用，避免多个工单误绑同一 Issue");
  }
  return {
    command: /** @type {const} */ ("mark-investigating"),
    help: state.help,
    ids,
    issueUrl: state.issueUrl,
    dryRun: state.dryRun,
    projectRef: state.projectRef,
    projectName: state.projectName,
    json: state.json,
  };
}

/**
 * @template {"resolve" | "reply"} T
 * @param {T} command
 * @param {string[]} argv
 */
function parseReplyWriteArgs(command, argv) {
  const state = createWriteState();
  /** @type {string | undefined} */
  let rawReply;
  /** @type {string | undefined} */
  let replyFile;
  /** @type {string | undefined} */
  let repliedBy;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;
    const commonNext = parseCommonWriteFlag(flag, argv, i, state);
    if (commonNext !== null) {
      i = commonNext;
      continue;
    }
    switch (flag) {
      case "--reply": {
        if (rawReply !== undefined) throw new Error("--reply 不能重复传入");
        const res = readRawReplyFlagValue(argv, i, "--reply");
        i = res.nextIndex;
        rawReply = res.value;
        break;
      }
      case "--reply-file": {
        if (replyFile !== undefined) throw new Error("--reply-file 不能重复传入");
        const res = readFlagValue(argv, i, "--reply-file");
        i = res.nextIndex;
        replyFile = res.value;
        break;
      }
      case "--replied-by": {
        const res = readFlagValue(argv, i, "--replied-by");
        i = res.nextIndex;
        repliedBy = validateGitHubLogin(res.value);
        break;
      }
      default:
        throw new Error(`未知参数：${token}`);
    }
  }

  const ids = [...state.idSet].sort((a, b) => a - b);
  let reply = "";
  if (!state.help) {
    if (ids.length === 0) throw new Error("必须至少提供一个 --id <工单ID>");
    if (state.issueUrl && ids.length > 1) {
      throw new Error("--issue-url 仅允许在传入单个 --id 时使用，避免多个工单误绑同一 Issue");
    }
    if (rawReply !== undefined && replyFile !== undefined) {
      throw new Error("--reply 与 --reply-file 互斥，只能二选一");
    }
    if (rawReply === undefined && replyFile === undefined) {
      throw new Error("必须通过 --reply 或 --reply-file 提供管理员回复");
    }
    const replyContent = replyFile !== undefined ? readReplyFile(replyFile) : /** @type {string} */ (rawReply);
    reply = normalizeAdminReply(replyContent);
  }

  return {
    command,
    help: state.help,
    ids,
    reply,
    replyFile,
    repliedBy,
    issueUrl: state.issueUrl,
    dryRun: state.dryRun,
    projectRef: state.projectRef,
    projectName: state.projectName,
    json: state.json,
  };
}
